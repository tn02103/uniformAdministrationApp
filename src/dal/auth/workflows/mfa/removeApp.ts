import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { removeMfaAppSchema, RemoveMfaAppInput } from "@/zod/auth";
import { deleteTwoFactorApp, findLatestVerifiedAppId, findTwoFactorApp } from "../../data/twoFactorApp";
import { getDefaultMfaMethod, updateMfaSettings } from "../../data/user";
import { logSecurityAuditEntry } from "../../shared/audit";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { getClientInfo } from "../../shared/request";

/**
 * Removes a TOTP app (verified or unverified) belonging to the current user.
 *
 * If the deleted app was the current default 2FA method, the default is
 * automatically reassigned to the most recently verified remaining app, or
 * reset to `"email"` if none remain.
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
    ).then(async ([user, { appId }]) => {
        const { logData } = await getClientInfo();

        const logBase = {
            action: "REMOVE_2FA_APP" as const,
            userId: user.id,
            organisationId: user.organisationId,
            ...logData,
        };

        return prisma.$transaction(async (tx) => {
            const app = await findTwoFactorApp(appId, tx);

            if (!app) {
                await logSecurityAuditEntry({ ...logBase, debugLevel: LogDebugLevel.WARNING, success: false, details: `Remove 2FA app failed: app ${appId} not found` });
                throw new Error("Two-factor app not found");
            }
            if (app.userId !== user.id) {
                await logSecurityAuditEntry({ ...logBase, debugLevel: LogDebugLevel.WARNING, success: false, details: `Remove 2FA app failed: app ${appId} belongs to a different user` });
                throw new Error("Two-factor app does not belong to the current user");
            }

            const defaultMethod = await getDefaultMfaMethod(tx, user.id, user.organisationId);
            await deleteTwoFactorApp(tx, appId, user.id);

            // Only update the default method if the deleted app was the current default
            if (defaultMethod === appId) {
                const default2FAMethod = await findLatestVerifiedAppId(tx, user.id) ?? "email";
                await updateMfaSettings(user.id, user.organisationId, { default2FAMethod }, tx);
            }

            await logSecurityAuditEntry({ ...logBase, debugLevel: LogDebugLevel.SUCCESS, success: true, details: `2FA app ${appId} removed successfully` });

            return { success: true };
        });
    });
