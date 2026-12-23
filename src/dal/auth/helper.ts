import { AuthRole } from "@/lib/AuthRoles";
import dayjs from "@/lib/dayjs";
import { prisma } from "@/lib/db";
import { ReadonlyHeaders } from "next/dist/server/web/spec-extension/adapters/headers";
import { ReadonlyRequestCookies } from "next/dist/server/web/spec-extension/adapters/request-cookies";
import { userAgent } from "next/server";
import z from "zod";
import { AuthConfig } from "./config";
import { LogDebugLevel } from "./LogDebugLevel.enum";


// ########## SCHEMAS AND TYPES ##########
export type UserAgent = ReturnType<typeof userAgent>;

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

export const getIPAddress = (headers: ReadonlyHeaders) => {
    return headers.get('true-client-ip') ?? headers.get('x-forwarded-for') ?? "Unknown IP";
}

export type SecurityActionTypes = "LOGIN_ATTEMPT" | "LOGIN_MFA_CHALLENGE" | "LOGIN_MFA_VERIFY" | "LOGIN_MFA_RESEND_CODE"
    | "REFRESH_ACCESS_TOKEN" | "LOGOUT" | "CREATE_2FA_APP"
    | "VERIFY_2FA_APP" | "REMOVE_2FA_APP" | "SET_DEFAULT_2FA_METHOD" | "TOGGLE_2FA" | "CHANGE_PASSWORD" | "FORCED_CHANGE_PASSWORD" | "PASSWORD_RESET_REQUEST" | "PASSWORD_RESET_EXECUTE"
    | "PASSWORD_RESET_VALIDATE" | "ADMIN_PASSWORD_RESET" | "LOGOUT_OTHER_DEVICES" | "ADMIN_LOGOUT_ALL_DEVICES" | "SESSION_VALIDATION";

type LogSecurityAuditEntryData = {
    action: SecurityActionTypes;
    debugLevel: LogDebugLevel;
    userId?: string;
    deviceId?: string;
    organisationId?: string;
    success: boolean;
    ipAddress: string;
    userAgent: UserAgent;
    details: string;
}

/**
 * Writes one entry of the security audit log (login, MFA, refresh, logout, password and 2FA changes, ...).
 * `success: false` entries are failures; `debugLevel` rates how suspicious the event is.
 */
export const logSecurityAuditEntry = async (data: LogSecurityAuditEntryData) => {
    const { userId, organisationId, success, ipAddress, details, action, deviceId, debugLevel } = data;
    const userAgent = JSON.stringify(data.userAgent);

    await prisma.auditLog.create({
        data: {
            debugLevel: debugLevel.valueOf(),
            userId,
            deviceId,
            details,
            organisationId,
            ipAddress,
            userAgent,
            action,
            state: success ? "SUCCESS" : "FAILURE",
            entity: "",
        }
    });
}

// ########## SESSION LIFETIME ##########
/** Idle timeout of a session in days: depends only on whether the login used a second factor. */
export const getSessionIdleDays = (mfaUsed: boolean): number =>
    mfaUsed ? AuthConfig.session.mfa.idleDays : AuthConfig.session.password.idleDays;

/**
 * Absolute end of life of a new session, fixed at login (Session.absoluteEOL).
 * Password only: 30 days, password + MFA: 90 days, admins capped at 30 days.
 */
export const calculateSessionAbsoluteEOL = ({ mfaUsed, role, now = new Date() }: {
    mfaUsed: boolean;
    role: AuthRole;
    now?: Date;
}): Date => {
    const { password, mfa, adminMaxAbsoluteDays } = AuthConfig.session;
    let days = mfaUsed ? mfa.absoluteDays : password.absoluteDays;
    if (role >= AuthRole.admin) {
        days = Math.min(days, adminMaxAbsoluteDays);
    }
    return dayjs(now).add(days, "days").toDate();
}

/**
 * End of life of a new refresh token of the session: min(absoluteEOL, now + idle timeout).
 * A session is never extended beyond its absoluteEOL.
 */
export const calculateRefreshTokenEOL = (session: { mfaUsed: boolean; absoluteEOL: Date }, now: Date = new Date()): Date => {
    const idleEOL = dayjs(now).add(getSessionIdleDays(session.mfaUsed), "days");
    return idleEOL.isBefore(session.absoluteEOL) ? idleEOL.toDate() : new Date(session.absoluteEOL);
}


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

/**
 * Binary check whether a request comes from a different client family than the stored user agent.
 * The family is browser name + OS name; versions, device type, model and CPU are ignored
 * (they change with updates or are frozen by the browsers).
 * Counts as changed: a different browser or OS name, a missing browser or OS name on either side,
 * or a stored user agent that cannot be parsed.
 * @param stored - JSON string of the stored user agent (as written by JSON.stringify(userAgent(...)))
 */
export const userAgentFamilyChanged = (stored: string | null | undefined, current: UserAgent): boolean => {
    let storedUA: Partial<UserAgent> | null;
    try {
        storedUA = JSON.parse(stored ?? "null");
    } catch {
        return true;
    }
    const storedBrowser = storedUA?.browser?.name;
    const storedOS = storedUA?.os?.name;
    const currentBrowser = current?.browser?.name;
    const currentOS = current?.os?.name;
    if (!storedBrowser || !storedOS || !currentBrowser || !currentOS) {
        return true;
    }
    return storedBrowser !== currentBrowser || storedOS !== currentOS;
}
