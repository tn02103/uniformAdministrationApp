import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { ForcedChangePasswordDALSchema, ForcedChangePasswordDALType } from "@/zod/auth";
import { clearPasswordChangeFlag, readAccessToken } from "../../data/accessToken";
import { isPasswordChangeRequired } from "../../data/user";
import { logSecurityAuditEntry } from "../../shared/audit";
import { consumeForcedChangePasswordLimit, isForcedChangePasswordLimitReached } from "../../shared/limits";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { getClientInfo } from "../../shared/request";
import { applyPasswordChange } from "./applyPasswordChange";

type ForcedChangePasswordError = { error: { tooManyRequests: true } };

/**
 * Forced password change flow — used when a user must change their password on login
 * (e.g. after an admin reset).
 *
 * - Requires `AuthRole.user`.
 * - Security guard: rejects the call if `changePasswordOnLogin` is not set on the user,
 *   preventing this endpoint from being used outside the intended flow.
 * - On success: hashes the new password, invalidates all other active sessions
 *   and refresh tokens, updates the iron-session flag, and sends a notification email.
 *
 * @param data - Validated payload containing `newPassword`.
 * @returns `undefined` on success, or one of the following error shapes:
 *   - `{ error: { tooManyRequests: true } }` — rate limit exceeded (5 attempts per 15 minutes per user)
 * @throws {Error} If the user record cannot be found, or if the forced-change flag is not set.
 */
export const userForcedChangePassword = async (data: ForcedChangePasswordDALType): Promise<void | ForcedChangePasswordError> => {
    const [user, { newPassword }] = await genericSAValidator(
        AuthRole.user,
        data,
        ForcedChangePasswordDALSchema,
        undefined,
        { allowWhenPasswordChangeRequired: true },
    );

    const { ipAddress, agent } = await getClientInfo();

    if (await isForcedChangePasswordLimitReached(user.id)) {
        return { error: { tooManyRequests: true } };
    }
    await consumeForcedChangePasswordLimit(user.id);

    const changeRequired = await isPasswordChangeRequired(user.id);
    if (changeRequired === null) {
        throw new Error("User not found");
    }

    if (!changeRequired) {
        await logSecurityAuditEntry({
            action: "FORCED_CHANGE_PASSWORD",
            debugLevel: LogDebugLevel.WARNING,
            userId: user.id,
            success: false,
            ipAddress,
            userAgent: agent,
            details: "Forced password change rejected: flag not set",
        });
        throw new Error("Password change not required");
    }

    const { sessionId } = await readAccessToken();
    await applyPasswordChange(user, newPassword, sessionId, "FORCED_CHANGE_PASSWORD", ipAddress, agent);
    await clearPasswordChangeFlag();
};
