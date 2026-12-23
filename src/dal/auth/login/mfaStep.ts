import { AuthenticationException, AuthenticationExceptionData } from "@/errors/Authentication";
import { prisma } from "@/lib/db";
import { sendPasswordCompromisedEmail } from "@/lib/email/passwordCompromisedEmail";
import { LoginMfaFormSchema, LoginMfaFormType } from "@/zod/auth";
import { AuthConfig } from "../config";
import { sha256HashMatches } from "../crypto";
import { logSecurityAuditEntry } from "../audit";
import { UserAgent } from "../request";
import { LogDebugLevel } from "../LogDebugLevel.enum";
import { __unsecuredVerifyLoginTotp } from "../mfa/verify";
import { burnChallenges, ChallengeClosedException, deleteChallengeCookie, LoadedLoginChallenge, loadOpenChallenge, notClosedChallengeWhere, openChallengeWhere } from "./challenge";
import { resolveLoginContext } from "./device";
import { handleSuccessfulLogin } from "./handleSuccessfulLogin";
import { IpPenalty, isUserFailureLimitReached, loginIpLimit } from "./limits";
import { registerFailedAttempt } from "./registerFailedAttempt";
import { LoginFailure, runLoginAction } from "./runLoginAction";

export type LoginMfaReturnType = { loginSuccessful: true } | ({ loginSuccessful: false } & LoginFailure);

type VerifiedCode = { method: "email" } | { method: "totp"; appId: string; step: number };

/**
 * MFA step of the login. The challenge is taken from the httpOnly challenge cookie; the password is not resent.
 * A correct code completes the login in one transaction: consume the challenge, store the TOTP step,
 * create device / session / refresh token. Cookies are set after the commit.
 */
export const userLoginMfa = async (props: LoginMfaFormType): Promise<LoginMfaReturnType> => runLoginAction<LoginMfaReturnType>({
    action: "LOGIN_MFA_VERIFY",
    timingDelay: true,
    toResult: (failure) => ({ loginSuccessful: false, ...failure }),
}, async ({ cookieList, ipAddress, agent, logData }) => {
    const parsed = LoginMfaFormSchema.safeParse(props);
    if (!parsed.success) {
        await loginIpLimit.consume(ipAddress, IpPenalty.invalidInput, agent);
        throw new AuthenticationException("MFA props could not be passed via zod schema", "UnknownError", LogDebugLevel.CRITICAL, logData);
    }
    const { method, code } = parsed.data;

    const challenge = await loadOpenChallenge(cookieList, logData).catch(async (e) => {
        await loginIpLimit.consume(ipAddress, IpPenalty.failedAttempt, agent);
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
        return handleWrongCode(challenge, attempt, logData, ipAddress, agent);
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
                    ...notClosedChallengeWhere,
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
});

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
): Promise<never> => {
    await loginIpLimit.consume(ipAddress, IpPenalty.failedAttempt, agent);
    const { locked } = await registerFailedAttempt(challenge.userId, "mfa", logData);
    if (locked) {
        // registerFailedAttempt burned all open challenges of the user
        throw new ChallengeClosedException("User is now blocked due to too many failed login attempts", "User Blocked", LogDebugLevel.WARNING, logData);
    }

    if (attempt >= AuthConfig.loginChallenge.maxAttempts) {
        await burnChallenges([challenge.id]);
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
