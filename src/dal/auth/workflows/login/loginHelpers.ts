import { AuthenticationException, AuthenticationExceptionData, ExceptionType } from "@/errors/Authentication";
import { DbUser, prisma } from "@/lib/db";
import { sendTokenViaEmail } from "@/lib/email/emailToken";
import { sendUserBlockedEmail } from "@/lib/email/userBlockedEmail";
import { Organisation } from "@/prisma/client";
import { randomInt } from "crypto";
import { ReadonlyRequestCookies } from "next/dist/server/web/spec-extension/adapters/request-cookies";
import { cookies } from "next/headers";
import { setTimeout } from "timers/promises";
import { DeviceIdsCookie, DeviceIdsCookieAccount, getDeviceAccountFromCookies, getValidatedDevice, LoginDevice } from "../../data/device";
import { burnLoginChallenges, burnLoginChallengesOfUser, deleteChallengeCookie, findLoginChallengeByCookie, getChallengeCookie, LoadedLoginChallenge } from "../../data/loginChallenge";
import { endSessions } from "../../data/session";
import { countFailedLogin, LOCKOUT_THRESHOLD, lockUser } from "../../data/user";
import { logSecurityAuditEntry, SecurityActionTypes } from "../../shared/audit";
import { AuthConfig } from "../../shared/config";
import { sha256Hash } from "../../shared/crypto";
import { consumeEmailSendLimit, consumeUserFailureLimit, loginIpLimit, LoginIpPenalty } from "../../shared/limits";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { getRequestContext, RequestContext, UserAgent } from "../../shared/request";

/*
 * Steps shared by the login actions (password step, MFA step, email resend).
 * A step that only one action needs lives in the file of that action.
 */

// ########## ACTION FRAME ##########
/**
 * The challenge can not be used anymore (missing, tampered, expired, consumed or burned).
 * The challenge cookie is deleted and the user has to restart the login with the password.
 */
export class ChallengeClosedException extends AuthenticationException {
    restartLogin = true as const;
}

/** A failed login action as the client sees it */
export type LoginFailure = {
    exceptionType: ExceptionType;
    /** The challenge is gone: the user has to restart the login with the password */
    restartLogin?: true;
};

type RunLoginActionOptions<TResult> = {
    /** Audit action of the entry written for a failure */
    action: SecurityActionTypes;
    /** Random delay of 0–100 ms before anything runs, against timing analysis */
    timingDelay?: boolean;
    /** Runs for every AuthenticationException, before the audit entry */
    onAuthenticationFailure?: (e: AuthenticationException) => Promise<void>;
    /** Builds the action's return value for a failure */
    toResult: (failure: LoginFailure) => TResult;
};

/**
 * Frame of the public login actions (password step, MFA step, email resend):
 * 1. optional random delay, read the request (`getRequestContext`)
 * 2. IP limit reached → TooManyRequests
 * 3. run the action
 *
 * An AuthenticationException thrown by the action becomes a failure result: one audit entry with its message and
 * level (not for TooManyRequests: limits log once when they are reached). A ChallengeClosedException also deletes
 * the challenge cookie and asks the client to restart the login. Any other error is logged and answered UnknownError.
 */
export const runLoginAction = async <TResult>(
    { action, timingDelay, onAuthenticationFailure, toResult }: RunLoginActionOptions<TResult>,
    run: (ctx: RequestContext) => Promise<TResult>,
): Promise<TResult> => {
    const cookieList = await cookies();
    try {
        if (timingDelay) {
            await setTimeout(Math.random() * 100);
        }
        const ctx = await getRequestContext();
        if (await loginIpLimit.isReached(ctx.ipAddress)) {
            throw new AuthenticationException("Too many requests from this IP address", "TooManyRequests", LogDebugLevel.WARNING, ctx.logData);
        }
        return await run(ctx);
    } catch (e) {
        if (!(e instanceof AuthenticationException)) {
            console.error(`Uncaught error in the login action ${action}:`, e);
            return toResult({ exceptionType: "UnknownError" });
        }

        await onAuthenticationFailure?.(e);
        if (e.exceptionType !== "TooManyRequests") {
            await logSecurityAuditEntry({
                ...e.data,
                success: false,
                debugLevel: e.debugLevel,
                action,
                details: e.message,
            });
        }

        if (e instanceof ChallengeClosedException) {
            deleteChallengeCookie(cookieList);
            return toResult({ exceptionType: e.exceptionType, restartLogin: true });
        }
        return toResult({ exceptionType: e.exceptionType });
    }
}

// ########## LOGIN CONTEXT ##########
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
 * An unknown device (no, wrong or malformed cookie entry) is not an error; it is created by completeLogin.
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

// ########## FAILED ATTEMPT ##########
type FailedAttemptSource = "password" | "mfa";

/**
 * Registers a failed login attempt of a known user: a wrong password or a wrong second-factor code.
 * Used by the password step and the MFA step, so failed MFA codes count towards the lockout as well.
 *
 * Stand-in for #512: it keeps today's lockout (User.failedLoginCount, User.active = false). #512 replaces the
 * internals (time window, User.lockedAt) without changing the call sites.
 *
 * The caller writes the audit entry of the failed attempt itself; this function only logs the lockout.
 * @returns locked: true if the account was locked by this attempt
 */
export const registerFailedAttempt = async (
    { id: userId, organisationId }: Pick<DbUser, "id" | "organisationId">,
    source: FailedAttemptSource,
    logData: AuthenticationExceptionData,
): Promise<{ locked: boolean }> => {
    const limit = await consumeUserFailureLimit(userId);
    if (limit.firstHit) {
        await logSecurityAuditEntry({
            ...logData,
            userId,
            success: false,
            debugLevel: LogDebugLevel.WARNING,
            action: "LOGIN_ATTEMPT",
            details: "Failed-attempt limit of the user reached",
        });
    }

    const updatedUser = await countFailedLogin(userId);
    if (updatedUser.failedLoginCount < LOCKOUT_THRESHOLD || !updatedUser.active) {
        return { locked: false };
    }

    await prisma.$transaction(async (tx) => {
        await lockUser(tx, userId);
        await endSessions(tx, { userId, organisationId }, "USER_LOCKED");
        await burnLoginChallengesOfUser(tx, userId);
    });
    await logSecurityAuditEntry({
        ...logData,
        userId,
        success: false,
        debugLevel: LogDebugLevel.CRITICAL,
        action: "LOGIN_ATTEMPT",
        details: `Account locked after ${updatedUser.failedLoginCount} failed attempts (last failure: ${source})`,
    });
    await sendUserBlockedEmail(userId);
    return { locked: true };
}

// ########## OPEN CHALLENGE ##########
/**
 * Loads the challenge of the challenge cookie and checks that it can still be used:
 * cookie present, challenge exists, secret matches, not consumed / burned, not expired, attempts left, user still active.
 * Adds the user and organisation to `logData`. A failure costs a point on the IP limit.
 * @throws ChallengeClosedException with the audit level of the reason
 */
export const loadOpenChallenge = async ({ cookieList, ipAddress, agent, logData }: RequestContext): Promise<LoadedLoginChallenge> => {
    try {
        const cookieValue = getChallengeCookie(cookieList);
        if (!cookieValue) {
            // the browser drops the cookie after 10 minutes: most likely an expired challenge
            throw new ChallengeClosedException("No login challenge cookie (expired or never started)", "AuthenticationFailed", LogDebugLevel.INFO, logData);
        }
        const challenge = await findLoginChallengeByCookie(cookieValue);
        if (!challenge) {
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
            await burnLoginChallenges([challenge.id]);
            throw new ChallengeClosedException("User was locked or deactivated during the login challenge", "AuthenticationFailed", LogDebugLevel.WARNING, logData);
        }
        return challenge;
    } catch (e) {
        await loginIpLimit.consume(ipAddress, LoginIpPenalty.failedAttempt, agent);
        throw e;
    }
}

// ########## EMAIL CODE ##########
/** 6-digit email code from a CSPRNG */
export const generateEmailCode = () => randomInt(0, 1_000_000).toString().padStart(6, "0");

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
