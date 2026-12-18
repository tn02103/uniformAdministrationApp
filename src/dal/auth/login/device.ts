import { AuthenticationExceptionData } from "@/errors/Authentication";
import { DbDevice, DbTransactionClient, DbUser, prisma } from "@/lib/db";
import { Organisation, Prisma } from "@/prisma/client";
import { ReadonlyRequestCookies } from "next/dist/server/web/spec-extension/adapters/request-cookies";
import { deviceSecretMatches, DeviceIdsCookie, DeviceIdsCookieAccount, FingerprintValidationResult, generateDeviceSecret, getDeviceAccountFromCookies, hashDeviceSecret, RiskLevel, UserAgent, validateDeviceFingerprint } from "../helper";

const deviceInclude = {
    include: { sessions: true },
    // needed to verify the device secret of the cookie
    omit: { secretHash: false },
} satisfies Prisma.DeviceDefaultArgs;
export type LoginDevice = Prisma.DeviceGetPayload<typeof deviceInclude>;

/**
 * Loads the device of the cookie account. A device is only returned if deviceId, userId and the device secret all match.
 * Any mismatch means "unknown device" and returns null.
 */
export const getValidatedDevice = async (account: DeviceIdsCookieAccount | null, userId: string): Promise<LoginDevice | null> => {
    if (!account || account.userId !== userId) {
        return null;
    }

    const device = await prisma.device.findFirst({
        where: {
            id: account.deviceId,
            userId,
            valid: true,
        },
        ...deviceInclude,
    });
    if (!device || !deviceSecretMatches(account.deviceSecret, device.secretHash)) {
        return null;
    }
    return device;
}

type CreateDeviceProps = {
    userId: string;
    organisationId: string;
    userAgent: UserAgent;
    ipAddress: string;
    mfaMethod: null | "email" | "totp";
}
/**
 * Creates a new device with a fresh device secret inside the login transaction.
 * Must only be called once the whole login (password and, if required, MFA) succeeded.
 * The caller writes the returned account into the device cookie after the transaction committed.
 */
export const __unsecuredCreateDevice = async (client: DbTransactionClient, props: CreateDeviceProps): Promise<{ device: DbDevice, account: DeviceIdsCookieAccount }> => {
    const { userId, organisationId, userAgent, ipAddress, mfaMethod } = props;
    const deviceSecret = generateDeviceSecret();

    const device = await client.device.create({
        data: {
            userId,
            name: `${userAgent.os.name} ${userAgent.os.version} - ${userAgent.browser.name}`.substring(0, 50),
            secretHash: hashDeviceSecret(deviceSecret),
            lastIpAddress: ipAddress,
            lastUsedAt: new Date(),
            userAgent: JSON.stringify(userAgent),
            lastMFAAt: mfaMethod ? new Date() : undefined,
            lastUsedMFAType: mfaMethod ?? undefined,
        },
    });

    const account: DeviceIdsCookieAccount = {
        deviceId: device.id,
        deviceSecret,
        organisationId,
        userId,
        lastUsedAt: new Date().toISOString(),
    };
    return { device, account };
}

export type UserLoginData = AuthenticationExceptionData & {
    user: DbUser;
    organisationId: string;
    organisation: Organisation;
    ipAddress: string;
    agent: UserAgent;
    /** Cookie account of the validated device. null if the device is unknown */
    account: DeviceIdsCookieAccount | null;
    fingerprint: FingerprintValidationResult;
    /** Device validated by deviceId, userId and device secret. null if the device is unknown */
    device: LoginDevice | null;
    /** Parsed device cookie (all accounts of this browser) */
    accountCookie: DeviceIdsCookie | null;
}

type ResolveLoginContextProps = {
    cookieList: ReadonlyRequestCookies;
    user: DbUser;
    organisation: Organisation;
    ipAddress: string;
    agent: UserAgent;
}
/**
 * Resolves the device of this browser for the user, read-only: nothing is created or updated.
 * An unknown device (no, wrong or malformed cookie entry) is not an error; it is created by handleSuccessfulLogin.
 */
export const resolveLoginContext = async ({ cookieList, user, organisation, ipAddress, agent }: ResolveLoginContextProps): Promise<UserLoginData> => {
    // A device is the tuple (browser, user): it is only known if deviceId, userId and device secret match
    const { account: cookieAccount, accountCookie } = getDeviceAccountFromCookies({ cookieList, organisationId: organisation.id, userId: user.id });
    const device = await getValidatedDevice(cookieAccount, user.id);
    const account = device ? cookieAccount : null;

    const fingerprint: FingerprintValidationResult = (device && account)
        ? await validateDeviceFingerprint({
            current: { ipAddress, userAgent: agent, deviceId: account.deviceId },
            expected: { ipAddress: device.lastIpAddress, deviceId: device.id, userAgent: device.userAgent },
        })
        : { riskLevel: RiskLevel.LOW, reasons: [] };

    return {
        ipAddress,
        userAgent: agent,
        organisationId: organisation.id,
        userId: user.id,
        deviceId: device?.id,
        user,
        organisation,
        agent,
        account,
        fingerprint,
        device,
        accountCookie,
    };
}
