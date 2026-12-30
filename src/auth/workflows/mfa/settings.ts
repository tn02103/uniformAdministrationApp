import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import {
    setDefaultMfaMethodSchema,
    SetDefaultMfaMethodInput,
    toggleUserMfaSchema,
    ToggleUserMfaInput,
} from "@/zod/auth";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { getClientInfo } from "../../shared/request";
import { AuditLogs, TwoFactorApps, Users } from "../../data";

/**
 * Sets the default MFA delivery method for the current user.
 *
 * @param data - `{ method: string }` — Either `"email"` or the UUID of a verified TOTP app.
 * @throws {Error} If the supplied app ID is not found, not verified, or belongs to another user.
 */
export const setDefaultMfaMethod = async (data: SetDefaultMfaMethodInput) =>
    genericSAValidator(
        AuthRole.user,
        data,
        setDefaultMfaMethodSchema,
    ).then(async ([user, { method }]) => {
        const { logData } = await getClientInfo();

        const logBase = {
            action: "SET_DEFAULT_2FA_METHOD" as const,
            userId: user.id,
            organisationId: user.organisationId,
            ...logData,
        };

        if (method !== "email") {
            const app = await TwoFactorApps.find(method);

            if (!app || app.verifiedAt === null || app.userId !== user.id) {
                await AuditLogs.logSecurityEntry({ ...logBase, debugLevel: LogDebugLevel.WARNING, success: false, details: `Set default MFA method failed: invalid method ${method}` });
                throw new Error("Invalid 2FA method: app not found or not verified");
            }
        }

        await Users.updateMfaSettings(user.id, user.organisationId, { default2FAMethod: method });

        await AuditLogs.logSecurityEntry({ ...logBase, debugLevel: LogDebugLevel.SUCCESS, success: true, details: `Default MFA method set to ${method === "email" ? "email" : "TOTP app"}` });
    });

/**
 * Enables or disables MFA for the current user.
 *
 * Disabling is blocked when the organisation rule is `"required"`, or when
 * it is `"administrators"` and the user holds an admin role or higher.
 * Disabling needs a step-up confirmation (#824), enabling does not.
 * On disable, `default2FAMethod` is also reset to `null`.
 *
 * @param data - `{ enabled: boolean }` — `true` to enable, `false` to disable.
 * @throws {Error} If disabling is prevented by the organisation's MFA policy.
 */
export const toggleUserMfa = async (data: ToggleUserMfaInput) =>
    genericSAValidator(
        AuthRole.user,
        data,
        toggleUserMfaSchema,
        undefined,
        // data is not validated yet: everything except an explicit `true` needs the confirmation
        { requireStepUp: data.enabled !== true },
    ).then(async ([user, { enabled }]) => {
        const { logData } = await getClientInfo();

        const logBase = {
            action: "TOGGLE_2FA" as const,
            userId: user.id,
            organisationId: user.organisationId,
            ...logData,
        };

        if (!enabled) {
            const dbUser = await Users.getMfaPolicy(user.id, user.organisationId);
            const rule = dbUser?.organisation?.organisationConfiguration?.twoFactorAuthRule;

            if (rule === "required") {
                await AuditLogs.logSecurityEntry({ ...logBase, debugLevel: LogDebugLevel.WARNING, success: false, details: "Disable MFA blocked: organisation requires two-factor authentication" });
                throw new Error("Cannot disable 2FA: organisation requires two-factor authentication");
            }

            if (rule === "administrators" && dbUser && dbUser.role >= AuthRole.admin) {
                await AuditLogs.logSecurityEntry({ ...logBase, debugLevel: LogDebugLevel.WARNING, success: false, details: "Disable MFA blocked: administrators are required to use two-factor authentication" });
                throw new Error("Cannot disable 2FA: administrators are required to use two-factor authentication");
            }
        }

        await Users.updateMfaSettings(user.id, user.organisationId, {
            twoFAEnabled: enabled,
            ...(enabled === false ? { default2FAMethod: null } : {}),
        });

        await AuditLogs.logSecurityEntry({ ...logBase, debugLevel: LogDebugLevel.SUCCESS, success: true, details: `MFA ${enabled ? "enabled" : "disabled"} successfully` });
    });
