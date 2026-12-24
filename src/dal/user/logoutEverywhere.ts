import { genericSAValidator } from "@/actions/validations";
import { logSecurityAuditEntry } from "@/dal/auth/shared/audit";
import { getIPAddress } from "@/dal/auth/shared/request";
import { LogDebugLevel } from "@/dal/auth/shared/LogDebugLevel.enum";
import { __unsecuredRevokeAllSessions } from "@/dal/auth/data/session";
import { AuthRole } from "@/lib/AuthRoles";
import { AdminLogoutUserEverywhereInput, AdminLogoutUserEverywhereSchema } from "@/zod/user";
import { headers } from "next/headers";
import { userAgent } from "next/server";

/**
 * Admin action: logs a user of the admin's organisation out on all devices.
 *
 * Ends every session of the target user and revokes all of their active refresh
 * tokens. Writes a security audit entry for the target user that names the admin.
 * An admin cannot use this on their own user; they use "log out from all devices"
 * on their profile instead.
 *
 * @param data - `userId` of the target user.
 * @throws {Error} If `userId` is the admin's own user.
 */
export const adminLogoutUserEverywhere = (data: AdminLogoutUserEverywhereInput) =>
    genericSAValidator(AuthRole.admin, data, AdminLogoutUserEverywhereSchema, { userId: data.userId })
        .then(async ([admin, { userId }]) => {
            if (admin.id === userId) {
                throw new Error("Admins cannot log out their own user with this action");
            }

            const headerList = await headers();
            const ipAddress = getIPAddress(headerList);
            const agent = userAgent({ headers: headerList });

            const { sessionCount, refreshTokenCount } = await __unsecuredRevokeAllSessions(userId, admin.organisationId, "ADMIN_LOGOUT_ALL");

            await logSecurityAuditEntry({
                action: "ADMIN_LOGOUT_ALL_DEVICES",
                debugLevel: LogDebugLevel.INFO,
                userId,
                organisationId: admin.organisationId,
                success: true,
                ipAddress,
                userAgent: agent,
                details: `Admin ${admin.username} logged the user out on all devices: ${sessionCount} sessions ended, ${refreshTokenCount} refresh tokens revoked`,
            });
        });
