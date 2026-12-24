import { genericSAValidator } from "@/actions/validations"
import { AuthRole } from "@/lib/AuthRoles"
import { prisma } from "@/lib/db";
import { TOTP } from "otpauth";
import z from "zod"
import { logSecurityAuditEntry } from "../../shared/audit";
import { getIPAddress } from "../../shared/request";
import { getIronSession } from "@/lib/ironSession";
import { headers } from "next/headers";
import { userAgent } from "next/server";
import { SAReturnType } from "@/dal/_helper/testHelper";
import dayjs from "@/lib/dayjs";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";

const AppConfig = {
    digits: 6,
    period: 30,
    window: 1,
}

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
).then(async ([{ organisationId, id }, data]) => prisma.$transaction(async (client) => {
    const userId = data.userId || id;
    // VALIDATE USER
    const headerList = await headers();
    const ipAddress = getIPAddress(headerList);
    // deviceId of the current session: validated at login (deviceId, userId and device secret)
    const { deviceId } = await getIronSession();
    const agent = userAgent({ headers: headerList });
    if (!deviceId) throw new Error('Device not recognized. Please login again.');

    // Remove unverified apps
    await client.twoFactorApp.deleteMany({
        where: {
            userId: userId,
            verifiedAt: null
        }
    });

    const user = await client.user.findUnique({
        where: {
            id: userId,
            organisationId: organisationId
        },
        include: {
            organisation: true,
            twoFactorApps: true
        }
    });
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
    const useSecret = (
        String(process.env.STAGE).toLowerCase() === "local"
        || String(process.env.STAGE).toLowerCase() === "dev"
    ) && process.env.TEST_2FA_APP_SECRET; // Allow fixed secret in local env for testing

    // CREATE APP
    const totp = new TOTP({
        label: user.name!,
        issuer: 'Uniformadmin-' + user.organisation.acronym,
        digits: AppConfig.digits,
        period: AppConfig.period,
        secret: useSecret ? process.env.TEST_2FA_APP_SECRET : undefined, // Allow fixed secret in local env for testing
    });

    const app = await client.twoFactorApp.create({
        data: {
            secret: totp.secret.base32,
            userId: user.id!,
            appName: name,
            verifiedAt: null,
        }
    });
    await logSecurityAuditEntry({
        ipAddress,
        organisationId,
        userId: id,
        deviceId,
        action: "CREATE_2FA_APP",
        success: true,
        details: `Created new 2FA app for user ${user.username} (${user.id})`,
        userAgent: agent,
        debugLevel: LogDebugLevel.INFO,
    });

    return { url: totp.toString(), appId: app.id };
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
).then(async ([{ id }, data]) => {

    return prisma.twoFactorApp.delete({
        where: {
            id: data.appId,
            userId: data.userId || id,
            verifiedAt: null
        }
    });
});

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
).then(async ([{ organisationId, id }, { token, appId, ...data }]) => prisma.$transaction(async (client) => {
    const userId = data.userId || id;
    // VALIDATE USER
    const headerList = await headers();
    const ipAddress = getIPAddress(headerList);
    // deviceId of the current session: validated at login (deviceId, userId and device secret)
    const { deviceId } = await getIronSession();
    const agent = userAgent({ headers: headerList });
    if (!deviceId) throw new Error('Device not recognized. Please login again.');

    const logAudit = (success: boolean, details: string, debugLevel: LogDebugLevel) => logSecurityAuditEntry({
        ipAddress,
        organisationId,
        userId: id,
        deviceId,
        action: "VERIFY_2FA_APP",
        success,
        details,
        userAgent: agent,
        debugLevel,
    });

    const dbApp = await client.twoFactorApp.findFirst({
        where: {
            id: appId,
            user: {
                id: userId,
                organisationId: organisationId
            }
        },
        include: {
            user: true
        },
        omit: { secret: false },
    });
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

    const totp = new TOTP({
        secret: dbApp.secret,
        digits: AppConfig.digits,
        period: AppConfig.period,
    });

    const validateResult = totp.validate({
        token,
        window: AppConfig.window
    });
    if (!Number.isInteger(validateResult)) {
        await logAudit(false, 'Invalid TOTP token provided', LogDebugLevel.WARNING);
        return { success: false, error: 'Invalid token' };
    }

    await client.twoFactorApp.update({
        where: { id: dbApp.id },
        data: { verifiedAt: new Date() }
    });
    if (dbApp.user.twoFAEnabled === false || dbApp.user.default2FAMethod === "email") {
        await client.user.update({
            where: { id: dbApp.user.id },
            data: {
                twoFAEnabled: true,
                default2FAMethod: dbApp.id
            }
        });
    }
    await logAudit(true, `2FA app verified (${appId})`, LogDebugLevel.INFO);
    return { success: true };
}));
