import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import dayjs from "@/lib/dayjs";
import z from "zod"
import { SAReturnType } from "@/dal/_helper/testHelper";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { getClientInfo } from "../../shared/request";
import { AccessTokens, AuditLogs, Db, TwoFactorApps, Users } from "../../data";

// The three actions below only ever work on the user of the session: a second factor is set up by its owner,
// never by an admin for someone else (an admin could otherwise register an app on their own phone for the user).

const addPropSchema = z.object({
    appName: z.string().min(1).max(20, "string.max;value:20")
});
type AddPropType = z.infer<typeof addPropSchema>;
type AddAuthAppReturnType = SAReturnType<{
    url: string;
    appId: string;
}>
export const addTwoFactorApp = async (props: AddPropType): AddAuthAppReturnType => genericSAValidator(
    AuthRole.user,
    props,
    addPropSchema,
    undefined,
    { requireStepUp: true },
).then(async ([{ organisationId, id: userId }, data]) => Db.transaction(async (tx) => {
    const { logData } = await getClientInfo();
    // deviceId of the current session: validated at login (deviceId, userId and device secret)
    const { deviceId } = await AccessTokens.read();
    if (!deviceId) throw new Error('Device not recognized. Please login again.');

    // Remove unverified apps
    await TwoFactorApps.removeAllUnverified(tx, userId);

    const user = await Users.findWithTwoFactorApps(tx, userId, organisationId);
    if (!user) throw new Error('User not found');

    // Verify app name is unique for user
    const name = data.appName.trim();
    if (user.twoFactorApps.find(app => app.appName.toLowerCase() === name.toLowerCase())) {
        return {
            error: {
                formElement: "appName",
                message: "custom.auth.2fa.appNameNotUnique"
            }
        }
    }
    const app = await TwoFactorApps.create(tx, {
        userId: user.id,
        appName: name,
        label: user.name!,
        issuer: 'Uniformadmin-' + user.organisation.acronym,
    });
    await AuditLogs.logSecurityEntry({
        ...logData,
        organisationId,
        userId,
        deviceId,
        action: "CREATE_2FA_APP",
        success: true,
        details: `Created new 2FA app (${app.appId})`,
        debugLevel: LogDebugLevel.INFO,
    });

    return app;
}));


const RemovedUnverifiedAuthAppSchema = z.object({
    appId: z.string().uuid(),
});
type RemovedUnverifiedAuthAppType = z.infer<typeof RemovedUnverifiedAuthAppSchema>;

export const removeUnverifiedTwoFactorApp = async (props: RemovedUnverifiedAuthAppType) => genericSAValidator(
    AuthRole.user,
    props,
    RemovedUnverifiedAuthAppSchema,
).then(([{ id }, { appId }]) => TwoFactorApps.removeUnverified(appId, id));

const verifyPropSchema = z.object({
    token: z.string().min(6).max(6),
    appId: z.string().min(1),
});
type VerifyPropType = z.infer<typeof verifyPropSchema>;
type VerifyReturnType = Promise<{
    success: true;
} | { success: false; error: string }>;
export const verifyTwoFactorAuthApp = async (props: VerifyPropType): VerifyReturnType => genericSAValidator(
    AuthRole.user,
    props,
    verifyPropSchema,
).then(async ([{ organisationId, id: userId }, { token, appId }]) => Db.transaction(async (tx) => {
    const { logData } = await getClientInfo();
    // deviceId of the current session: validated at login (deviceId, userId and device secret)
    const { deviceId } = await AccessTokens.read();
    if (!deviceId) throw new Error('Device not recognized. Please login again.');

    const logAudit = (success: boolean, details: string, debugLevel: LogDebugLevel) => AuditLogs.logSecurityEntry({
        ...logData,
        organisationId,
        userId,
        deviceId,
        action: "VERIFY_2FA_APP",
        success,
        details,
        debugLevel,
    });

    const dbApp = await TwoFactorApps.findWithSecret(tx, appId, userId, organisationId);
    if (!dbApp) {
        void logAudit(false, `2FA app not found (${appId})`, LogDebugLevel.WARNING);
        return { success: false, error: "custom.auth.2fa.appNotFound" };
    }
    if (dbApp.verifiedAt) {
        void logAudit(false, `2FA app already verified (${appId})`, LogDebugLevel.INFO);
        return { success: false, error: "custom.auth.2fa.appAlreadyVerified" };
    }
    if (dayjs(dbApp.createdAt).isBefore(dayjs().subtract(1, 'hour'))) {
        void logAudit(false, `2FA app verification expired (${appId})`, LogDebugLevel.INFO);
        return { success: false, error: "custom.auth.2fa.verificationExpired" };
    }

    if (!TwoFactorApps.isTotpCodeValid(dbApp.secret, token)) {
        void logAudit(false, 'Invalid TOTP token provided', LogDebugLevel.WARNING);
        return { success: false, error: "custom.auth.2fa.codeInvalid" };
    }

    await TwoFactorApps.markVerified(tx, dbApp.id);
    if (dbApp.user.twoFAEnabled === false || dbApp.user.default2FAMethod === "email") {
        await Users.updateMfaSettings(dbApp.user.id, organisationId, { twoFAEnabled: true, default2FAMethod: dbApp.id }, tx);
    }
    await logAudit(true, `2FA app verified (${appId})`, LogDebugLevel.INFO);
    return { success: true };
}));
