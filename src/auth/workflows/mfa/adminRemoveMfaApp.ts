import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { sendMfaAppRemovedByAdminEmail } from "@/lib/email/mfaAppRemovedByAdminEmail";
import { AdminRemoveMfaAppInput, adminRemoveMfaAppSchema } from "@/zod/auth";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { getClientInfo } from "../../shared/request";
import { AuditLogs, Db, Sessions, TwoFactorApps } from "../../data";
import { removeAppAndReassignDefault } from "./removeAppAndReassignDefault";

/**
 * Admin action: removes a TOTP app of a user of the admin's organisation, e.g. because the phone was lost or stolen.
 *
 * The lost device probably still has a session, so all sessions of the user are ended and their refresh tokens
 * revoked. If the app was the default method, the default is reassigned. The user can still log in: email is always
 * offered as second factor. The user is notified by email, and the audit entry is written for the user and names
 * the admin.
 *
 * Needs a step-up confirmation (#824).
 *
 * @param data - `userId` of the target user and `appId` of the app to remove (verified or unverified).
 * @throws {Error} If `userId` is the admin's own user, or the app does not belong to the target user.
 */
export const adminRemoveMfaApp = (data: AdminRemoveMfaAppInput): Promise<void> =>
    genericSAValidator(
        AuthRole.admin,
        data,
        adminRemoveMfaAppSchema,
        { userId: data.userId, twoFactorAppId: data.appId },
        { requireStepUp: true },
    ).then(async ([admin, { userId, appId }]) => {
        if (admin.id === userId) {
            throw new Error("Admins cannot manage the MFA of their own user with this action");
        }

        const { organisationId } = admin;
        const { logData } = await getClientInfo();

        const { appName, sessionCount, refreshTokenCount } = await Db.transaction(async (tx) => {
            const app = await TwoFactorApps.findOfUser(tx, appId, userId, organisationId);
            if (!app) {
                throw new Error("Two-factor app does not belong to the user");
            }
            await removeAppAndReassignDefault(tx, { appId, userId, organisationId });
            const ended = await Sessions.end(tx, { userId, organisationId }, "ADMIN_LOGOUT_ALL");
            return { appName: app.appName, ...ended };
        });

        await AuditLogs.logSecurityEntry({
            ...logData,
            action: "ADMIN_REMOVE_2FA_APP",
            debugLevel: LogDebugLevel.INFO,
            userId,
            organisationId,
            success: true,
            details: `TOTP app "${appName}" removed by admin "${admin.username}": ${sessionCount} sessions ended, ${refreshTokenCount} refresh tokens revoked`,
        });
        await sendMfaAppRemovedByAdminEmail({ userId, appName, adminName: admin.name, removedAt: new Date() });
    });
