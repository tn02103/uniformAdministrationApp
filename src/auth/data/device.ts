import { DbTransactionClient, prisma } from "@/lib/db";
import { Prisma } from "@/prisma/client";
import { ReadonlyRequestCookies } from "next/dist/server/web/spec-extension/adapters/request-cookies";
import z from "zod";
import { AuthConfig } from "../shared/config";
import { generateSecret, sha256Hash, sha256HashMatches } from "../shared/crypto";
import { UserAgent, userAgentFamilyChanged } from "../shared/request";

// ########## COOKIE ##########
/**
 * One entry of the device cookie. A device is bound to the tuple (browser, user),
 * so the cookie holds one entry per (organisation, user).
 * `deviceSecret` is a random value; only its sha256 hash is stored in `Device.secretHash`.
 */
const DeviceIdsCookieAccountSchema = z.object({
    deviceId: z.string().uuid(),
    deviceSecret: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    organisationId: z.string().uuid(),
    userId: z.string().uuid(),
    lastUsedAt: z.string().datetime(),
});
const DeviceIdsCookieSchema = z.object({
    lastUsed: DeviceIdsCookieAccountSchema,
    otherAccounts: z.array(DeviceIdsCookieAccountSchema)
});
export type DeviceIdsCookie = z.infer<typeof DeviceIdsCookieSchema>;
export type DeviceIdsCookieAccount = z.infer<typeof DeviceIdsCookieAccountSchema>;

export type GetAccountProps = {
    cookieList: ReadonlyRequestCookies;
    organisationId?: string;
    userId?: string;
}
export type GetDeviceAccountFromCookiesReturn = {
    account: DeviceIdsCookieAccount | null;
    accountCookie: DeviceIdsCookie | null;
}
/**
 * Parses the device cookie. A missing or malformed cookie is treated as "no device".
 * If organisationId and userId are provided, the account entry of that user is returned.
 * The returned account is NOT validated against the database: use it only together with a device secret check.
 */
export const getAccountFromCookies = ({ cookieList, organisationId, userId }: GetAccountProps): GetDeviceAccountFromCookiesReturn => {
    const accountCookie = parseDeviceCookie(cookieList.get(AuthConfig.deviceCookie)?.value);
    if (!accountCookie) {
        return { account: null, accountCookie: null };
    }
    if (!organisationId || !userId) {
        return { account: null, accountCookie };
    }

    const account = [accountCookie.lastUsed, ...accountCookie.otherAccounts]
        .find(x => x.organisationId === organisationId && x.userId === userId) ?? null;
    return { account, accountCookie };
}

const parseDeviceCookie = (value: string | undefined): DeviceIdsCookie | null => {
    if (!value) return null;
    try {
        const parsed = DeviceIdsCookieSchema.safeParse(JSON.parse(value));
        return parsed.success ? parsed.data : null;
    } catch {
        return null;
    }
}

/**
 * Writes `account` into the device cookie. Any other entry of the same (organisation, user) is replaced.
 * Keeps at most `AuthConfig.maxDeviceCookieAccounts` entries, dropping the least recently used ones.
 *
 * `asLastUsed` (default true) makes `account` the lastUsed entry. The refresh flow reads only lastUsed, so it must
 * only change once a login is complete. With `asLastUsed: false` the current lastUsed entry of another user is kept
 * (e.g. a login that stops at the MFA step must not log out the user currently logged in on this browser).
 */
export const setAccountCookie = ({ cookieList, accountCookie, account, asLastUsed = true }: {
    cookieList: ReadonlyRequestCookies;
    accountCookie: DeviceIdsCookie | null;
    account: DeviceIdsCookieAccount;
    asLastUsed?: boolean;
}) => {
    const isSameAccount = (x: DeviceIdsCookieAccount) => x.organisationId === account.organisationId && x.userId === account.userId;
    const keptLastUsed = (!asLastUsed && accountCookie && !isSameAccount(accountCookie.lastUsed))
        ? accountCookie.lastUsed
        : null;

    const otherAccounts = [
        ...(keptLastUsed ? [account] : []),
        ...(accountCookie ? [accountCookie.lastUsed, ...accountCookie.otherAccounts] : [])
            .filter(x => !isSameAccount(x) && x !== keptLastUsed),
    ]
        .sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt))
        .slice(0, AuthConfig.maxDeviceCookieAccounts - 1);

    const cookie: DeviceIdsCookie = { lastUsed: keptLastUsed ?? account, otherAccounts };
    cookieList.set(AuthConfig.deviceCookie, JSON.stringify(cookie), { httpOnly: true, secure: true, path: '/', sameSite: 'strict' });
}

// ########## READ / CHECK ##########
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
export const getValidated = async (account: DeviceIdsCookieAccount | null, userId: string, agent: UserAgent): Promise<ValidatedDeviceResult> => {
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
export const matchesToken = (account: DeviceIdsCookieAccount | null | undefined, token: RefreshTokenDevice): boolean =>
    !!account
    && account.deviceId === token.deviceId
    && account.userId === token.userId
    && account.organisationId === token.user.organisationId
    && token.device.userId === token.userId
    && token.device.valid
    && sha256HashMatches(account.deviceSecret, token.device.secretHash);

// ########## CREATE / UPDATE ##########
type DeviceLoginProps = {
    userId: string;
    organisationId: string;
    userAgent: UserAgent;
    ipAddress: string;
    /** second factor of this login, null for a login with password only */
    mfaMethod: null | "email" | "totp";
}
/** Columns that every login writes */
const deviceLoginData = ({ userAgent, ipAddress, mfaMethod }: DeviceLoginProps) => ({
    lastIpAddress: ipAddress,
    lastUsedAt: new Date(),
    userAgent: JSON.stringify(userAgent),
    lastMFAAt: mfaMethod ? new Date() : undefined,
    lastUsedMFAType: mfaMethod ?? undefined,
}) satisfies Prisma.DeviceUpdateInput;

/**
 * Creates a new device with a fresh device secret inside the login transaction.
 * Must only be called once the whole login (password and, if required, MFA) succeeded.
 * @returns the entry for the device cookie: write it after the transaction committed
 */
export const create = async (tx: DbTransactionClient, props: DeviceLoginProps): Promise<DeviceIdsCookieAccount> => {
    const { userId, organisationId, userAgent } = props;
    const deviceSecret = generateSecret();
    const device = await tx.device.create({
        data: {
            ...deviceLoginData(props),
            userId,
            name: `${userAgent.os.name} ${userAgent.os.version} - ${userAgent.browser.name}`.substring(0, 50),
            secretHash: sha256Hash(deviceSecret),
        },
    });
    return {
        deviceId: device.id,
        deviceSecret,
        organisationId,
        userId,
        lastUsedAt: new Date().toISOString(),
    };
}

/**
 * Records a login on a known device (see `getValidated`).
 * @returns the updated entry for the device cookie: write it after the transaction committed
 */
export const updateOnLogin = async (tx: DbTransactionClient, account: DeviceIdsCookieAccount, props: DeviceLoginProps): Promise<DeviceIdsCookieAccount> => {
    await tx.device.update({
        // valid: a device that was removed since `getValidated` must not get a new session
        where: { id: account.deviceId, userId: props.userId, valid: true },
        data: deviceLoginData(props),
    });
    return { ...account, lastUsedAt: new Date().toISOString() };
}

type OwnedDevice = { deviceId: string; userId: string; organisationId: string };
const ownedValidDevice = ({ deviceId, userId, organisationId }: OwnedDevice) =>
    ({ id: deviceId, userId, user: { organisationId }, valid: true }) satisfies Prisma.DeviceWhereInput;

/** @returns false if the user has no such valid device */
export const rename = async (device: OwnedDevice, name: string): Promise<boolean> => {
    const { count } = await prisma.device.updateMany({
        where: ownedValidDevice(device),
        data: { name, updatedAt: new Date() },
    });
    return count > 0;
}

/**
 * Marks the device as removed: it is unknown to the next login and cannot refresh anymore.
 * The caller has to end its sessions.
 * @returns false if the user has no such valid device
 */
export const invalidate = async (tx: DbTransactionClient, device: OwnedDevice): Promise<boolean> => {
    const { count } = await tx.device.updateMany({
        where: ownedValidDevice(device),
        data: { valid: false, updatedAt: new Date() },
    });
    return count > 0;
}
