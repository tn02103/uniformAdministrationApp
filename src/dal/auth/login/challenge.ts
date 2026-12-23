import { AuthenticationException, AuthenticationExceptionData } from "@/errors/Authentication";
import dayjs from "@/lib/dayjs";
import { DbUser, prisma } from "@/lib/db";
import { sendTokenViaEmail } from "@/lib/email/emailToken";
import { Prisma } from "@/prisma/client";
import { randomBytes, randomInt } from "crypto";
import { ReadonlyRequestCookies } from "next/dist/server/web/spec-extension/adapters/request-cookies";
import z from "zod";
import { AuthConfig } from "../config";
import { logSecurityAuditEntry, sha256Hash, sha256HashMatches } from "../helper";
import { LogDebugLevel } from "../LogDebugLevel.enum";
import { consumeEmailSendLimit } from "./limits";

/** A second factor the user can use for a login challenge */
export type LoginMfaMethod =
    | { id: "email"; type: "email" }
    | { id: string; type: "totp"; name: string };

const challengeInclude = {
    // the nested omit keeps the payload type in line with the global omit (GetPayload does not know it)
    include: { user: { omit: { password: true } }, organisation: true },
    // needed to verify the challenge secret of the cookie and the email code
    omit: { secretHash: false, codeHash: false },
} satisfies Prisma.LoginChallengeDefaultArgs;
export type LoadedLoginChallenge = Prisma.LoginChallengeGetPayload<typeof challengeInclude>;

/**
 * The challenge can not be used anymore (missing, tampered, expired, consumed or burned).
 * The challenge cookie is deleted and the user has to restart the login with the password.
 */
export class ChallengeClosedException extends AuthenticationException {
    restartLogin = true as const;
}

// ########## SECRETS AND CODES ##########
/** Random challenge secret (32 bytes, base64url) */
export const generateChallengeSecret = () => randomBytes(32).toString("base64url");

/** 6-digit email code from a CSPRNG */
export const generateEmailCode = () => randomInt(0, 1_000_000).toString().padStart(6, "0");

// ########## COOKIE ##########
const ChallengeCookieSchema = z.object({
    id: z.string().uuid(),
    secret: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
export type ChallengeCookie = z.infer<typeof ChallengeCookieSchema>;

/** Parses `<id>.<secret>`. A malformed value returns null. */
export const parseChallengeCookie = (value: string | undefined): ChallengeCookie | null => {
    if (!value) return null;
    const separator = value.indexOf(".");
    if (separator < 0) return null;
    const parsed = ChallengeCookieSchema.safeParse({
        id: value.substring(0, separator),
        secret: value.substring(separator + 1),
    });
    return parsed.success ? parsed.data : null;
}

export const setChallengeCookie = (cookieList: ReadonlyRequestCookies, id: string, secret: string) => {
    cookieList.set(AuthConfig.challengeCookie, `${id}.${secret}`, {
        httpOnly: true,
        secure: true,
        sameSite: "strict",
        path: "/",
        maxAge: AuthConfig.loginChallenge.lifetimeMinutes * 60,
    });
}

export const deleteChallengeCookie = (cookieList: ReadonlyRequestCookies) => {
    cookieList.delete(AuthConfig.challengeCookie);
}

// ########## STATE ##########
/** Prisma filter: challenge can still be used for a code attempt */
export const openChallengeWhere = (now: Date = new Date()) => ({
    consumedAt: null,
    burnedAt: null,
    expiresAt: { gt: now },
    attempts: { lt: AuthConfig.loginChallenge.maxAttempts },
}) satisfies Prisma.LoginChallengeWhereInput;

/** Burns the challenge: it can never be used again. */
export const burnChallenge = (id: string) => prisma.loginChallenge.updateMany({
    where: { id, consumedAt: null, burnedAt: null },
    data: { burnedAt: new Date(), codeHash: null },
});

// ########## METHODS ##########
/**
 * Second factors the user may use: email plus every verified TOTP app. The user's default method comes first.
 */
export const getLoginMfaMethods = async (user: DbUser): Promise<LoginMfaMethod[]> => {
    const apps = await prisma.twoFactorApp.findMany({
        where: {
            userId: user.id,
            user: { organisationId: user.organisationId },
            verifiedAt: { not: null },
        },
        orderBy: { createdAt: "asc" },
    });
    const appMethods: LoginMfaMethod[] = apps.map(app => ({ id: app.id, type: "totp", name: app.appName }));
    const defaultApp = appMethods.find(m => m.id === user.default2FAMethod);
    if (defaultApp) {
        return [defaultApp, { id: "email", type: "email" }, ...appMethods.filter(m => m !== defaultApp)];
    }
    return [{ id: "email", type: "email" }, ...appMethods];
}

// ########## EMAIL CODE ##########
type SendEmailCodeProps = {
    user: DbUser;
    logData: AuthenticationExceptionData;
    action: "LOGIN_MFA_CHALLENGE" | "LOGIN_MFA_RESEND_CODE";
}
/**
 * Generates a new email code if the user's email-send limit allows it and sends it.
 * @returns the hash of the code to store on the challenge, or null if no email was sent because of the limit
 */
export const createAndSendEmailCode = async ({ user, logData, action }: SendEmailCodeProps): Promise<string | null> => {
    const limit = await consumeEmailSendLimit(user.id);
    if (!limit.allowed) {
        if (limit.firstHit) {
            await logSecurityAuditEntry({
                ...logData,
                success: false,
                debugLevel: LogDebugLevel.WARNING,
                action,
                details: "Email-send limit of the user reached, email code not sent",
            });
        }
        return null;
    }

    const code = generateEmailCode();
    // Not awaited: a slow or unreachable mail server must not delay or change the login response.
    // On failure the challenge stays usable and the user can request a new code.
    sendTokenViaEmail(user, code).catch((error) => {
        console.error("Failed to send the login email code", error);
    });
    return sha256Hash(code);
}

// ########## CREATE ##########
type CreateLoginChallengeProps = {
    user: DbUser;
    methods: LoginMfaMethod[];
    ipAddress: string;
    logData: AuthenticationExceptionData;
}
/**
 * Creates a login challenge after the password was verified. Burns the oldest open challenges so that a user
 * never has more than `maxOpenPerUser` open ones. Sends the email code if email is the first (default) method.
 * The caller has to check the challenge-creation limit and to set the challenge cookie.
 * @returns the challenge id and the plaintext secret for the cookie
 */
export const createLoginChallenge = async ({ user, methods, ipAddress, logData }: CreateLoginChallengeProps): Promise<{ id: string; secret: string }> => {
    const openChallenges = await prisma.loginChallenge.findMany({
        where: { userId: user.id, ...openChallengeWhere() },
        orderBy: { createdAt: "asc" },
        select: { id: true },
    });
    const toBurn = openChallenges.slice(0, Math.max(0, openChallenges.length - AuthConfig.loginChallenge.maxOpenPerUser + 1));
    if (toBurn.length > 0) {
        await prisma.loginChallenge.updateMany({
            where: { id: { in: toBurn.map(c => c.id) }, consumedAt: null, burnedAt: null },
            data: { burnedAt: new Date(), codeHash: null },
        });
    }

    const codeHash = methods[0].type === "email"
        ? await createAndSendEmailCode({ user, logData, action: "LOGIN_MFA_CHALLENGE" })
        : null;

    const secret = generateChallengeSecret();
    const challenge = await prisma.loginChallenge.create({
        data: {
            userId: user.id,
            organisationId: user.organisationId,
            methods: methods.map(m => m.id),
            secretHash: sha256Hash(secret),
            codeHash,
            expiresAt: dayjs().add(AuthConfig.loginChallenge.lifetimeMinutes, "minutes").toDate(),
            ipAddress,
            userAgent: JSON.stringify(logData.userAgent),
        },
    });
    return { id: challenge.id, secret };
}

// ########## LOAD ##########
/**
 * Loads the challenge of the challenge cookie and checks that it can still be used:
 * cookie present, challenge exists, secret matches (timing-safe), not consumed / burned, not expired,
 * attempts left, user still active.
 * @throws ChallengeClosedException with the audit level of the reason
 */
export const loadOpenChallenge = async (cookieList: ReadonlyRequestCookies, logData: AuthenticationExceptionData): Promise<LoadedLoginChallenge> => {
    const rawCookie = cookieList.get(AuthConfig.challengeCookie)?.value;
    if (!rawCookie) {
        // the browser drops the cookie after 10 minutes: most likely an expired challenge
        throw new ChallengeClosedException("No login challenge cookie (expired or never started)", "AuthenticationFailed", LogDebugLevel.INFO, logData);
    }
    const cookie = parseChallengeCookie(rawCookie);
    const challenge = cookie && await prisma.loginChallenge.findUnique({
        where: { id: cookie.id },
        ...challengeInclude,
    });
    if (!cookie || !challenge || !sha256HashMatches(cookie.secret, challenge.secretHash)) {
        throw new ChallengeClosedException("Unknown login challenge or wrong challenge secret", "AuthenticationFailed", LogDebugLevel.WARNING, logData);
    }

    logData.userId = challenge.userId;
    logData.organisationId = challenge.organisationId;

    if (challenge.consumedAt || challenge.burnedAt || challenge.attempts >= AuthConfig.loginChallenge.maxAttempts) {
        throw new ChallengeClosedException("Login challenge already consumed or burned (replay)", "AuthenticationFailed", LogDebugLevel.WARNING, logData);
    }
    if (challenge.expiresAt <= new Date()) {
        throw new ChallengeClosedException("Login challenge expired", "AuthenticationFailed", LogDebugLevel.INFO, logData);
    }
    if (!challenge.user.active || challenge.user.recDelete) {
        await burnChallenge(challenge.id);
        throw new ChallengeClosedException("User was locked or deactivated during the login challenge", "AuthenticationFailed", LogDebugLevel.WARNING, logData);
    }
    return challenge;
}
