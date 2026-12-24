import { AuthenticationException } from "@/errors/Authentication";
import { countResendOnLoginChallenge, setEmailCodeOnLoginChallenge } from "../../data/loginChallenge";
import { logSecurityAuditEntry } from "../../shared/audit";
import { loginIpLimit, LoginIpPenalty } from "../../shared/limits";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { createAndSendEmailCode, loadOpenChallenge, LoginFailure, runLoginAction } from "./loginHelpers";

export type ResendLoginEmailCodeReturnType = { success: true } | ({ success: false } & LoginFailure);

/**
 * Sends a new email code for the login challenge of the challenge cookie. Also used when the user switches from
 * TOTP to email. The new code replaces the old one; the attempts of the challenge are NOT reset.
 * Limited per challenge (`maxResends`) and per user (email sends).
 */
export const resendLoginEmailCode = async (): Promise<ResendLoginEmailCodeReturnType> => runLoginAction<ResendLoginEmailCodeReturnType>({
    action: "LOGIN_MFA_RESEND_CODE",
    toResult: (failure) => ({ success: false, ...failure }),
}, async (ctx) => {
    const { ipAddress, agent, logData } = ctx;
    const challenge = await loadOpenChallenge(ctx);
    if (!challenge.methods.includes("email")) {
        throw new AuthenticationException("Email is not an allowed method of this login challenge", "AuthenticationFailed", LogDebugLevel.WARNING, logData);
    }

    if (!await countResendOnLoginChallenge(challenge.id)) {
        await loginIpLimit.consume(ipAddress, LoginIpPenalty.failedAttempt, agent);
        await logSecurityAuditEntry({
            ...logData,
            success: false,
            debugLevel: LogDebugLevel.WARNING,
            action: "LOGIN_MFA_RESEND_CODE",
            details: "Resend limit of the login challenge reached",
        });
        throw new AuthenticationException("Resend limit of the login challenge reached", "TooManyRequests", LogDebugLevel.WARNING, logData);
    }

    const codeHash = await createAndSendEmailCode({ user: challenge.user, logData, action: "LOGIN_MFA_RESEND_CODE" });
    if (!codeHash) {
        // email-send limit of the user reached (logged once by createAndSendEmailCode)
        throw new AuthenticationException("Email-send limit of the user reached", "TooManyRequests", LogDebugLevel.WARNING, logData);
    }
    await setEmailCodeOnLoginChallenge(challenge.id, codeHash);

    await logSecurityAuditEntry({
        ...logData,
        success: true,
        debugLevel: LogDebugLevel.INFO,
        action: "LOGIN_MFA_RESEND_CODE",
        details: "Login email code re-sent",
    });
    return { success: true };
});
