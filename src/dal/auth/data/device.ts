import { ReadonlyRequestCookies } from "next/dist/server/web/spec-extension/adapters/request-cookies";
import z from "zod";
import { AuthConfig } from "../shared/config";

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
export const getDeviceAccountFromCookies = ({ cookieList, organisationId, userId }: GetAccountProps): GetDeviceAccountFromCookiesReturn => {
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
export const setDeviceAccountCookie = ({ cookieList, accountCookie, account, asLastUsed = true }: {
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
