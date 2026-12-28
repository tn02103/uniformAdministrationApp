import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { removeMfaAppSchema, RemoveMfaAppInput } from "@/zod/auth";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { getClientInfo } from "../../shared/request";
import { AuditLogs, Db, TwoFactorApps, Users } from "../../data";

/**
 * Removes a TOTP app (verified or unverified) belonging to the current user.
 *
 * If the deleted app was the current default 2FA method, the default is
 * automatically reassigned to the most recently verified remaining app, or
 * reset to `"email"` if none remain.
 *
 * Needs a step-up confirmation (#824).
 *
 * @param data - `{ appId: string }` — UUID of the TOTP app to remove.
 * @returns `{ success: true }` on success.
 * @throws {Error} If the app is not found or does not belong to the current user.
 */
export const removeMfaApp = async (data: RemoveMfaAppInput) =>
    genericSAValidator(
        AuthRole.user,
        data,
        removeMfaAppSchema,
        undefined,
        { requireStepUp: true },
    ).then(async ([user, { appId }]) => {
        const { logData } = await getClientInfo();

        const logBase = {
            action: "REMOVE_2FA_APP" as const,
            userId: user.id,
            organisationId: user.organisationId,
            ...logData,
        };

        return Db.transaction(async (tx) => {
            const app = await TwoFactorApps.find(appId, tx);

            if (!app) {
                await AuditLogs.logSecurityEntry({ ...logBase, debugLevel: LogDebugLevel.WARNING, success: false, details: `Remove 2FA app failed: app ${appId} not found` });
                throw new Error("Two-factor app not found");
            }
            if (app.userId !== user.id) {
                await AuditLogs.logSecurityEntry({ ...logBase, debugLevel: LogDebugLevel.WARNING, success: false, details: `Remove 2FA app failed: app ${appId} belongs to a different user` });
                throw new Error("Two-factor app does not belong to the current user");
            }

            const defaultMethod = await Users.getDefaultMfaMethod(tx, user.id, user.organisationId);
            await TwoFactorApps.remove(tx, appId, user.id);

            // Only update the default method if the deleted app was the current default
            if (defaultMethod === appId) {
                const default2FAMethod = await TwoFactorApps.findLatestVerifiedId(tx, user.id) ?? "email";
                await Users.updateMfaSettings(user.id, user.organisationId, { default2FAMethod }, tx);
            }

            await AuditLogs.logSecurityEntry({ ...logBase, debugLevel: LogDebugLevel.SUCCESS, success: true, details: `2FA app ${appId} removed successfully` });

            return { success: true };
        });
    });
