import { genericSAValidator } from "@/actions/validations";
import { getClientInfo, LogDebugLevel, AuditLogs, Sessions } from "@/auth";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { AdminLogoutUserEverywhereInput, AdminLogoutUserEverywhereSchema } from "@/zod/user";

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

            const { logData } = await getClientInfo();

            const { sessionCount, refreshTokenCount } = await prisma.$transaction((tx) =>
                Sessions.end(tx, { userId, organisationId: admin.organisationId }, "ADMIN_LOGOUT_ALL"));

            await AuditLogs.logSecurityEntry({
                action: "ADMIN_LOGOUT_ALL_DEVICES",
                debugLevel: LogDebugLevel.INFO,
                userId,
                organisationId: admin.organisationId,
                success: true,
                ...logData,
                details: `Admin ${admin.username} logged the user out on all devices: ${sessionCount} sessions ended, ${refreshTokenCount} refresh tokens revoked`,
            });
        });
