import { genericSAValidator } from "@/actions/validations";
import { logSecurityAuditEntry } from "@/dal/auth/shared/audit";
import { getClientInfo } from "@/dal/auth/shared/request";
import { LogDebugLevel } from "@/dal/auth/shared/LogDebugLevel.enum";
import { endSessions } from "@/dal/auth/data/session";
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
                endSessions(tx, { userId, organisationId: admin.organisationId }, "ADMIN_LOGOUT_ALL"));

            await logSecurityAuditEntry({
                action: "ADMIN_LOGOUT_ALL_DEVICES",
                debugLevel: LogDebugLevel.INFO,
                userId,
                organisationId: admin.organisationId,
                success: true,
                ...logData,
                details: `Admin ${admin.username} logged the user out on all devices: ${sessionCount} sessions ended, ${refreshTokenCount} refresh tokens revoked`,
            });
        });
