import { AuthenticationException, AuthenticationExceptionData } from "@/errors/Authentication";
import { sendPasswordCompromisedEmail } from "@/lib/email/passwordCompromisedEmail";
import { LoginMfaFormSchema, LoginMfaFormType } from "@/zod/auth";
import { burnLoginChallenges, consumeLoginChallenge, deleteChallengeCookie, LoadedLoginChallenge, reserveAttemptOnLoginChallenge } from "../../data/loginChallenge";
import { storeUsedTotpStep, verifyLoginTotp } from "../../data/twoFactorApp";
import { logSecurityAuditEntry } from "../../shared/audit";
import { AuthConfig } from "../../shared/config";
import { sha256HashMatches } from "../../shared/crypto";
import { isUserFailureLimitReached, loginIpLimit, LoginIpPenalty } from "../../shared/limits";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { UserAgent } from "../../shared/request";
import { completeLogin } from "./completeLogin";
import { ChallengeClosedException, loadOpenChallenge, LoginFailure, registerFailedAttempt, resolveLoginContext, runLoginAction } from "./loginHelpers";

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

    const result = await verifyLoginTotp(challenge.organisationId, challenge.userId, method, code);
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
    await loginIpLimit.consume(ipAddress, LoginIpPenalty.failedAttempt, agent);
    const { locked } = await registerFailedAttempt(challenge.user, "mfa", logData);
    if (locked) {
        // registerFailedAttempt burned all open challenges of the user
        throw new ChallengeClosedException("User is now blocked due to too many failed login attempts", "User Blocked", LogDebugLevel.WARNING, logData);
    }

    if (attempt >= AuthConfig.loginChallenge.maxAttempts) {
        await burnLoginChallenges([challenge.id]);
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
}, async (ctx) => {
    const { cookieList, ipAddress, agent, logData } = ctx;
    const parsed = LoginMfaFormSchema.safeParse(props);
    if (!parsed.success) {
        await loginIpLimit.consume(ipAddress, LoginIpPenalty.invalidInput, agent);
        throw new AuthenticationException("MFA props could not be passed via zod schema", "UnknownError", LogDebugLevel.CRITICAL, logData);
    }
    const { method, code } = parsed.data;

    const challenge = await loadOpenChallenge(ctx);
    const { user } = challenge;

    if (await isUserFailureLimitReached(user.id)) {
        throw new AuthenticationException("Too many failed attempts for this user", "TooManyRequests", LogDebugLevel.WARNING, logData);
    }

    // Reserve one attempt before the code is checked, so parallel guesses cannot exceed the attempt limit
    const attempt = await reserveAttemptOnLoginChallenge(challenge.id);
    if (attempt === null) {
        throw new ChallengeClosedException("Login challenge closed while the code was checked", "AuthenticationFailed", LogDebugLevel.WARNING, logData);
    }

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
    await completeLogin({
        userLoginData,
        cookieList,
        mfaMethod: verified.method,
        // throwing rolls back the whole login
        inTransaction: async (tx) => {
            if (!await consumeLoginChallenge(tx, challenge.id)) {
                throw new AuthenticationException("Lost the race to consume the login challenge (double submit)", "AuthenticationFailed", LogDebugLevel.INFO, logData);
            }
            if (verified.method === "totp" && !await storeUsedTotpStep(tx, verified.appId, user.id, verified.step)) {
                throw new AuthenticationException("TOTP replay: the same code was used in parallel", "AuthenticationFailed", LogDebugLevel.WARNING, logData);
            }
        },
    });

    deleteChallengeCookie(cookieList);
    return { loginSuccessful: true };
});
