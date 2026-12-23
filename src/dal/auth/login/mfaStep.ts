import { AuthenticationException, AuthenticationExceptionData } from "@/errors/Authentication";
import { prisma } from "@/lib/db";
import { sendPasswordCompromisedEmail } from "@/lib/email/passwordCompromisedEmail";
import { LoginMfaFormSchema, LoginMfaFormType } from "@/zod/auth";
import { cookies, headers } from "next/headers";
import { userAgent } from "next/server";
import { setTimeout } from "timers/promises";
import { AuthConfig } from "../config";
import { getIPAddress, logSecurityAuditEntry, sha256HashMatches, UserAgent } from "../helper";
import { LogDebugLevel } from "../LogDebugLevel.enum";
import { __unsecuredVerifyLoginTotp } from "../mfa/verify";
import { ChallengeClosedException, deleteChallengeCookie, LoadedLoginChallenge, loadOpenChallenge, openChallengeWhere } from "./challenge";
import { resolveLoginContext } from "./device";
import { handleSuccessfulLogin } from "./handleSuccessfulLogin";
import { consumeIpLimit, isIpLimitReached, isUserFailureLimitReached } from "./limits";
import { registerFailedAttempt } from "./registerFailedAttempt";

export type LoginMfaReturnType = { loginSuccessful: true } | {
    loginSuccessful: false;
    exceptionType: "AuthenticationFailed" | "User Blocked" | "TooManyRequests" | "UnknownError";
    /** The challenge is gone: the user has to restart the login with the password */
    restartLogin?: boolean;
};

type VerifiedCode = { method: "email" } | { method: "totp"; appId: string; step: number };

/**
 * MFA step of the login. The challenge is taken from the httpOnly challenge cookie; the password is not resent.
 * A correct code completes the login in one transaction: consume the challenge, store the TOTP step,
 * create device / session / refresh token. Cookies are set after the commit.
 */
export const LoginMfa = async (props: LoginMfaFormType): Promise<LoginMfaReturnType> => {
    const cookieList = await cookies();
    try {
        await setTimeout(Math.random() * 100); // Mitigate timing analysis attacks

        const headerList = await headers();
        const ipAddress = getIPAddress(headerList);
        const agent: UserAgent = userAgent({ headers: headerList });
        const logData: AuthenticationExceptionData = { ipAddress, userAgent: agent };

        if (await isIpLimitReached(ipAddress)) {
            throw new AuthenticationException("Too many requests from this IP address", "TooManyRequests", LogDebugLevel.WARNING, logData);
        }

        const parsed = LoginMfaFormSchema.safeParse(props);
        if (!parsed.success) {
            await consumeIpLimit(ipAddress, 2, agent);
            throw new AuthenticationException("MFA props could not be passed via zod schema", "UnknownError", LogDebugLevel.CRITICAL, logData);
        }
        const { method, code } = parsed.data;

        const challenge = await loadOpenChallenge(cookieList, logData).catch(async (e) => {
            await consumeIpLimit(ipAddress, 1, agent);
            throw e;
        });
        const { user } = challenge;

        if (await isUserFailureLimitReached(user.id)) {
            throw new AuthenticationException("Too many failed attempts for this user", "TooManyRequests", LogDebugLevel.WARNING, logData);
        }

        // Reserve one attempt before the code is checked, so parallel guesses cannot exceed the attempt limit
        const reserved = await prisma.loginChallenge.updateManyAndReturn({
            where: { id: challenge.id, ...openChallengeWhere() },
            data: { attempts: { increment: 1 } },
            select: { attempts: true },
        });
        if (reserved.length !== 1) {
            throw new ChallengeClosedException("Login challenge closed while the code was checked", "AuthenticationFailed", LogDebugLevel.WARNING, logData);
        }
        const attempt = reserved[0].attempts;

        const verified = await verifyCode(challenge, method, code, logData);
        if (!verified) {
            return await handleWrongCode(challenge, attempt, logData, ipAddress, agent);
        }

        // ############# COMPLETE THE LOGIN #############
        const userLoginData = await resolveLoginContext({
            cookieList,
            user,
            organisation: challenge.organisation,
            ipAddress,
            agent,
        });
        await handleSuccessfulLogin({
            userLoginData,
            cookieList,
            mfaMethod: verified.method,
            inTransaction: async (client) => {
                const consumed = await client.loginChallenge.updateMany({
                    where: {
                        id: challenge.id,
                        consumedAt: null,
                        burnedAt: null,
                        expiresAt: { gt: new Date() },
                        // the attempt of this request is already counted
                        attempts: { lte: AuthConfig.loginChallenge.maxAttempts },
                    },
                    data: { consumedAt: new Date(), codeHash: null },
                });
                if (consumed.count !== 1) {
                    throw new AuthenticationException("Lost the race to consume the login challenge (double submit)", "AuthenticationFailed", LogDebugLevel.INFO, logData);
                }

                if (verified.method === "totp") {
                    const stepStored = await client.twoFactorApp.updateMany({
                        where: {
                            id: verified.appId,
                            userId: user.id,
                            verifiedAt: { not: null },
                            OR: [
                                { lastUsedStep: null },
                                { lastUsedStep: { lt: verified.step } },
                            ],
                        },
                        data: { lastUsedStep: verified.step, lastUsedAt: new Date() },
                    });
                    if (stepStored.count !== 1) {
                        throw new AuthenticationException("TOTP replay: the same code was used in parallel", "AuthenticationFailed", LogDebugLevel.WARNING, logData);
                    }
                }
            },
        });

        deleteChallengeCookie(cookieList);
        return { loginSuccessful: true };
    } catch (e) {
        if (!(e instanceof AuthenticationException)) {
            console.error("Uncaught login MFA error:", e);
            return { loginSuccessful: false, exceptionType: "UnknownError" };
        }

        if (e.exceptionType !== "TooManyRequests") {
            await logSecurityAuditEntry({
                ...e.data,
                success: false,
                debugLevel: e.debugLevel,
                action: "LOGIN_MFA_VERIFY",
                details: e.message,
            });
        }

        if (e instanceof ChallengeClosedException) {
            deleteChallengeCookie(cookieList);
            return {
                loginSuccessful: false,
                exceptionType: e.exceptionType === "User Blocked" ? "User Blocked" : "AuthenticationFailed",
                restartLogin: true,
            };
        }
        return {
            loginSuccessful: false,
            exceptionType: e.exceptionType as "AuthenticationFailed" | "User Blocked" | "TooManyRequests" | "UnknownError",
        };
    }
}

/**
 * Checks the code against the challenge (email) or the TOTP app. Read-only.
 * @returns the verified method, or null if the code is wrong
 */
const verifyCode = async (challenge: LoadedLoginChallenge, method: string, code: string, logData: AuthenticationExceptionData): Promise<VerifiedCode | null> => {
    if (!challenge.methods.includes(method)) {
        await logSecurityAuditEntry({
            ...logData,
            success: false,
            debugLevel: LogDebugLevel.WARNING,
            action: "LOGIN_MFA_VERIFY",
            details: "MFA method is not allowed for this login challenge",
        });
        return null;
    }

    if (method === "email") {
        if (!challenge.codeHash || !sha256HashMatches(code, challenge.codeHash)) {
            return null;
        }
        return { method: "email" };
    }

    const result = await __unsecuredVerifyLoginTotp(challenge.organisationId, challenge.userId, method, code);
    if (!result.valid) {
        if (result.reason !== "wrongCode") {
            await logSecurityAuditEntry({
                ...logData,
                success: false,
                debugLevel: LogDebugLevel.WARNING,
                action: "LOGIN_MFA_VERIFY",
                details: result.reason === "stepAlreadyUsed"
                    ? "TOTP code valid but its time step was already used (replay)"
                    : `TOTP app rejected (${result.reason})`,
            });
        }
        return null;
    }
    return { method: "totp", appId: result.appId, step: result.step };
}

/**
 * Wrong code: the attempt is already counted on the challenge. Counts the failure for the user (#512 lockout)
 * and burns the challenge after the last attempt.
 */
const handleWrongCode = async (
    challenge: LoadedLoginChallenge,
    attempt: number,
    logData: AuthenticationExceptionData,
    ipAddress: string,
    agent: UserAgent,
): Promise<LoginMfaReturnType> => {
    await consumeIpLimit(ipAddress, 1, agent);
    const { locked } = await registerFailedAttempt(challenge.userId, "mfa", logData);
    if (locked) {
        // registerFailedAttempt burned all open challenges of the user
        throw new ChallengeClosedException("User is now blocked due to too many failed login attempts", "User Blocked", LogDebugLevel.WARNING, logData);
    }

    if (attempt >= AuthConfig.loginChallenge.maxAttempts) {
        await prisma.loginChallenge.updateMany({
            where: { id: challenge.id, consumedAt: null, burnedAt: null },
            data: { burnedAt: new Date(), codeHash: null },
        });
        await sendPasswordCompromisedEmail(challenge.userId);
        throw new ChallengeClosedException(
            `Login challenge burned after ${AuthConfig.loginChallenge.maxAttempts} wrong codes`,
            "AuthenticationFailed",
            LogDebugLevel.WARNING,
            logData
        );
    }
    throw new AuthenticationException(`Wrong MFA code (attempt ${attempt} of ${AuthConfig.loginChallenge.maxAttempts})`, "AuthenticationFailed", LogDebugLevel.INFO, logData);
}
