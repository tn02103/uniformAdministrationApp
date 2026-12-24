import { AuthenticationException, AuthenticationExceptionData } from "@/errors/Authentication";
import { sendPasswordCompromisedEmail } from "@/lib/email/passwordCompromisedEmail";
import { LoginMfaFormSchema, LoginMfaFormType } from "@/zod/auth";
import { AuthConfig } from "../../shared/config";
import { sha256HashMatches } from "../../shared/crypto";
import { logSecurityAuditEntry } from "../../shared/audit";
import { UserAgent } from "../../shared/request";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { __unsecuredVerifyLoginTotp } from "../../data/twoFactorApp";
import { burnChallenges, ChallengeClosedException, consumeLoginChallenge, deleteChallengeCookie, LoadedLoginChallenge, loadOpenChallenge, reserveAttemptOnLoginChallenge } from "../../data/loginChallenge";
import { resolveLoginContext } from "./device";
import { handleSuccessfulLogin } from "./completeLogin";
import { IpPenalty, isUserFailureLimitReached, loginIpLimit } from "../../shared/limits";
import { registerFailedAttempt } from "./registerFailedAttempt";
import { LoginFailure, runLoginAction } from "./loginHelpers";

export type LoginMfaReturnType = { loginSuccessful: true } | ({ loginSuccessful: false } & LoginFailure);

type VerifiedCode = { method: "email" } | { method: "totp"; appId: string; step: number };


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
    const attempt = await reserveAttemptOnLoginChallenge(challenge.id, logData);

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
            await consumeLoginChallenge(client, challenge.id, logData);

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
