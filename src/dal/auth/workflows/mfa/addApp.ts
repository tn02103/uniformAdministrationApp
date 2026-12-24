import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import dayjs from "@/lib/dayjs";
import { prisma } from "@/lib/db";
import z from "zod"
import { SAReturnType } from "@/dal/_helper/testHelper";
import { readAccessToken } from "../../data/accessToken";
import { createTwoFactorApp, deleteUnverifiedTwoFactorApp, deleteUnverifiedTwoFactorApps, findTwoFactorAppWithSecret, isTotpCodeValid, markTwoFactorAppVerified } from "../../data/twoFactorApp";
import { findUserWithTwoFactorApps, updateMfaSettings } from "../../data/user";
import { logSecurityAuditEntry } from "../../shared/audit";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { getClientInfo } from "../../shared/request";

const addPropSchema = z.object({
    userId: z.string().uuid().optional(),
    appName: z.string().min(1).max(20, "string.max;value:20")
});
type AddPropType = z.infer<typeof addPropSchema>;
type AddAuthAppReturnType = SAReturnType<{
    url: string;
    appId: string;
}>
export const addTwoFactorApp = async (props: AddPropType): AddAuthAppReturnType => genericSAValidator(
    props.userId ? AuthRole.admin : AuthRole.user,
    props,
    addPropSchema,
    { userId: props.userId }
).then(async ([{ organisationId, id }, data]) => prisma.$transaction(async (tx) => {
    const userId = data.userId || id;
    // VALIDATE USER
    const { logData } = await getClientInfo();
    // deviceId of the current session: validated at login (deviceId, userId and device secret)
    const { deviceId } = await readAccessToken();
    if (!deviceId) throw new Error('Device not recognized. Please login again.');

    // Remove unverified apps
    await deleteUnverifiedTwoFactorApps(tx, userId);

    const user = await findUserWithTwoFactorApps(tx, userId, organisationId);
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
    const app = await createTwoFactorApp(tx, {
        userId: user.id,
        appName: name,
        label: user.name!,
        issuer: 'Uniformadmin-' + user.organisation.acronym,
    });
    await logSecurityAuditEntry({
        ...logData,
        organisationId,
        userId: id,
        deviceId,
        action: "CREATE_2FA_APP",
        success: true,
        details: `Created new 2FA app for user ${user.username} (${user.id})`,
        debugLevel: LogDebugLevel.INFO,
    });

    return app;
}));


const RemovedUnverifiedAuthAppSchema = z.object({
    userId: z.string().uuid().optional(),
    appId: z.string().uuid(),
});
type RemovedUnverifiedAuthAppType = z.infer<typeof RemovedUnverifiedAuthAppSchema>;

export const removeUnverifiedTwoFactorApp = async (props: RemovedUnverifiedAuthAppType) => genericSAValidator(
    props.userId ? AuthRole.admin : AuthRole.user,
    props,
    RemovedUnverifiedAuthAppSchema,
    { userId: props.userId }
).then(([{ id }, data]) => deleteUnverifiedTwoFactorApp(data.appId, data.userId || id));

const verifyPropSchema = z.object({
    userId: z.string().uuid().optional(),
    token: z.string().min(6).max(6),
    appId: z.string().min(1),
});
type VerifyPropType = z.infer<typeof verifyPropSchema>;
type VerifyReturnType = Promise<{
    success: true;
} | { success: false; error: string }>;
export const verifyTwoFactorAuthApp = async (props: VerifyPropType): VerifyReturnType => genericSAValidator(
    props.userId ? AuthRole.admin : AuthRole.user,
    props,
    verifyPropSchema,
    { userId: props.userId }
).then(async ([{ organisationId, id }, { token, appId, ...data }]) => prisma.$transaction(async (tx) => {
    const userId = data.userId || id;
    // VALIDATE USER
    const { logData } = await getClientInfo();
    // deviceId of the current session: validated at login (deviceId, userId and device secret)
    const { deviceId } = await readAccessToken();
    if (!deviceId) throw new Error('Device not recognized. Please login again.');

    const logAudit = (success: boolean, details: string, debugLevel: LogDebugLevel) => logSecurityAuditEntry({
        ...logData,
        organisationId,
        userId: id,
        deviceId,
        action: "VERIFY_2FA_APP",
        success,
        details,
        debugLevel,
    });

    const dbApp = await findTwoFactorAppWithSecret(tx, appId, userId, organisationId);
    if (!dbApp) {
        logAudit(false, `2FA app not found (${appId})`, LogDebugLevel.WARNING);
        return { success: false, error: 'Unknown 2FA app' };
    }
    if (dbApp.verifiedAt) {
        logAudit(false, `2FA app already verified (${appId})`, LogDebugLevel.INFO);
        return { success: false, error: 'App already verified' };
    }
    if (dayjs(dbApp.createdAt).isBefore(dayjs().subtract(1, 'hour'))) {
        logAudit(false, `2FA app verification expired (${appId})`, LogDebugLevel.INFO);
        return { success: false, error: 'App verification expired. Please create a new one.' };
    }

    if (!isTotpCodeValid(dbApp.secret, token)) {
        await logAudit(false, 'Invalid TOTP token provided', LogDebugLevel.WARNING);
        return { success: false, error: 'Invalid token' };
    }

    await markTwoFactorAppVerified(tx, dbApp.id);
    if (dbApp.user.twoFAEnabled === false || dbApp.user.default2FAMethod === "email") {
        await updateMfaSettings(dbApp.user.id, organisationId, { twoFAEnabled: true, default2FAMethod: dbApp.id }, tx);
    }
    await logAudit(true, `2FA app verified (${appId})`, LogDebugLevel.INFO);
    return { success: true };
}));
