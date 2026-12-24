import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { SelfServiceChangePasswordDALSchema, SelfServiceChangePasswordDALType } from "@/zod/auth";
import { compare } from "bcrypt";
import { readAccessToken } from "../../data/accessToken";
import { getPasswordHash } from "../../data/user";
import { logSecurityAuditEntry } from "../../shared/audit";
import { consumeChangePasswordLimit, isChangePasswordLimitReached } from "../../shared/limits";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { getClientInfo } from "../../shared/request";
import { applyPasswordChange } from "./applyPasswordChange";

type ChangePasswordError =
    | { error: { formElement: "currentPassword"; message: string } }
    | { error: { tooManyRequests: true } };

/**
 * Self-service password change for the currently authenticated user.
 *
 * - Requires `AuthRole.user` or higher.
 * - Rate-limited to 5 failed attempts per 15 minutes per user.
 * - Verifies the current password via bcrypt before accepting the change.
 * - On success: hashes the new password, invalidates all other active sessions
 *   and refresh tokens (keeping the caller's current session alive), and sends
 *   a notification email asynchronously.
 * - Writes a security audit log entry for every attempt (success or failure), with exception of rate-limited attempts.
 *
 * @param data - Validated payload containing `currentPassword` and `newPassword`.
 * @returns `undefined` on success, or one of the following error shapes:
 *   - `{ error: { formElement: "currentPassword"; message: string } }` — wrong current password
 *   - `{ error: { tooManyRequests: true } }` — rate limit exceeded
 * @throws {Error} If the authenticated user record cannot be found in the database.
 */
export const userChangePassword = async (data: SelfServiceChangePasswordDALType): Promise<void | ChangePasswordError> => {
    const [user, { currentPassword, newPassword }] = await genericSAValidator(
        AuthRole.user,
        data,
        SelfServiceChangePasswordDALSchema,
    );

    const { ipAddress, agent } = await getClientInfo();

    if (await isChangePasswordLimitReached(user.id)) {
        console.warn("Too many failed password change attempts for user", user.id);
        return { error: { tooManyRequests: true } };
    }

    const passwordHash = await getPasswordHash(user.id);
    if (!passwordHash) {
        await logSecurityAuditEntry({
            action: "CHANGE_PASSWORD",
            debugLevel: LogDebugLevel.WARNING,
            userId: user.id,
            success: false,
            ipAddress,
            userAgent: agent,
            details: "Password change failed: user not found",
        });
        throw new Error("User not found");
    }

    const isValid = await compare(currentPassword, passwordHash);
    if (!isValid) {
        await consumeChangePasswordLimit(user.id);
        await logSecurityAuditEntry({
            action: "CHANGE_PASSWORD",
            debugLevel: LogDebugLevel.INFO,
            userId: user.id,
            success: false,
            ipAddress,
            userAgent: agent,
            details: "Password change failed: invalid current password",
        });
        return { error: { formElement: "currentPassword", message: "custom.auth.invalidCurrentPassword" } };
    }

    const { sessionId } = await readAccessToken();
    await applyPasswordChange(user, newPassword, sessionId, "CHANGE_PASSWORD", ipAddress, agent);
};
