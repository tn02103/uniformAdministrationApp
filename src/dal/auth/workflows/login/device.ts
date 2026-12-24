import { AuthenticationExceptionData } from "@/errors/Authentication";
import { DbDevice, DbTransactionClient, DbUser, prisma } from "@/lib/db";
import { Organisation, Prisma } from "@/prisma/client";
import { ReadonlyRequestCookies } from "next/dist/server/web/spec-extension/adapters/request-cookies";
import { generateSecret, sha256Hash, sha256HashMatches } from "../../shared/crypto";
import { DeviceIdsCookie, DeviceIdsCookieAccount, getDeviceAccountFromCookies } from "../../data/device";
import { UserAgent, userAgentFamilyChanged } from "../../shared/request";

const deviceInclude = {
    // needed to verify the device secret of the cookie
    omit: { secretHash: false },
} satisfies Prisma.DeviceDefaultArgs;
export type LoginDevice = Prisma.DeviceGetPayload<typeof deviceInclude>;

type ValidatedDeviceResult = {
    device: LoginDevice | null;
    /** true if deviceId, userId and secret matched but the client family (browser / OS name) differs from the device */
    clientFamilyChanged: boolean;
}
/**
 * Loads the device of the cookie account. A device is only returned if deviceId, userId and the device secret all match
 * and the client family (browser name + OS name, see userAgentFamilyChanged) is the one stored on the device.
 * Any mismatch means "unknown device" and returns no device: the login then creates a new one.
 */
export const getValidatedDevice = async (account: DeviceIdsCookieAccount | null, userId: string, agent: UserAgent): Promise<ValidatedDeviceResult> => {
    if (!account || account.userId !== userId) {
        return { device: null, clientFamilyChanged: false };
    }

    const device = await prisma.device.findFirst({
        where: {
            id: account.deviceId,
            userId,
            valid: true,
        },
        ...deviceInclude,
    });
    if (!device || !sha256HashMatches(account.deviceSecret, device.secretHash)) {
        return { device: null, clientFamilyChanged: false };
    }
    // the cookies of a known device were moved to a different browser / OS: treat it as a new device (new-login email)
    if (userAgentFamilyChanged(device.userAgent, agent)) {
        return { device: null, clientFamilyChanged: true };
    }
    return { device, clientFamilyChanged: false };
}

type RefreshTokenDevice = {
    deviceId: string;
    userId: string;
    user: { organisationId: string };
    device: { userId: string; valid: boolean; secretHash: string };
};
/**
 * Device check of the refresh (#752): the device cookie entry belongs to the token's device, user and organisation,
 * the device belongs to the token's user and is valid, and the device secret matches (timing-safe).
 * Without the matching device cookie the request does not come from the token's browser.
 */
export const deviceMatchesToken = (account: DeviceIdsCookieAccount | null | undefined, token: RefreshTokenDevice): boolean =>
    !!account
    && account.deviceId === token.deviceId
    && account.userId === token.userId
    && account.organisationId === token.user.organisationId
    && token.device.userId === token.userId
    && token.device.valid
    && sha256HashMatches(account.deviceSecret, token.device.secretHash);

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
    const deviceSecret = generateSecret();

    const device = await client.device.create({
        data: {
            userId,
            name: `${userAgent.os.name} ${userAgent.os.version} - ${userAgent.browser.name}`.substring(0, 50),
            secretHash: sha256Hash(deviceSecret),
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

/** Everything the login knows about the user and this browser once the user is found */
export type UserLoginData = {
    user: DbUser;
    organisation: Organisation;
    ipAddress: string;
    agent: UserAgent;
    /** Cookie account of the validated device. null if the device is unknown */
    account: DeviceIdsCookieAccount | null;
    /** Device validated by deviceId, userId and device secret. null if the device is unknown */
    device: LoginDevice | null;
    /** Parsed device cookie (all accounts of this browser) */
    accountCookie: DeviceIdsCookie | null;
    /** true if the cookie matched a device of the user, but from a different client family: the device counts as unknown */
    clientFamilyChanged: boolean;
}

/** Audit / exception data of a login: never the user or device rows themselves */
export const toLogData = ({ ipAddress, agent, organisation, user, device }: UserLoginData): AuthenticationExceptionData => ({
    ipAddress,
    userAgent: agent,
    organisationId: organisation.id,
    userId: user.id,
    deviceId: device?.id,
});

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
    const { device, clientFamilyChanged } = await getValidatedDevice(cookieAccount, user.id, agent);
    const account = device ? cookieAccount : null;

    return {
        user,
        organisation,
        ipAddress,
        agent,
        account,
        device,
        accountCookie,
        clientFamilyChanged,
    };
}
