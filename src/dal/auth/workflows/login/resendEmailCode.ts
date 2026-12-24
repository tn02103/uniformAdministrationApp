import { AuthenticationException } from "@/errors/Authentication";
import { prisma } from "@/lib/db";
import { AuthConfig } from "../../shared/config";
import { logSecurityAuditEntry } from "../../shared/audit";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { createAndSendEmailCode, loadOpenChallenge, openChallengeWhere } from "../../data/loginChallenge";
import { IpPenalty, loginIpLimit } from "../../shared/limits";
import { LoginFailure, runLoginAction } from "./loginHelpers";

export type ResendLoginEmailCodeReturnType = { success: true } | ({ success: false } & LoginFailure);

/**
 * Sends a new email code for the login challenge of the challenge cookie. Also used when the user switches from
 * TOTP to email. The new code replaces the old one; the attempts of the challenge are NOT reset.
 * Limited per challenge (`maxResends`) and per user (email sends).
 */
export const resendLoginEmailCode = async (): Promise<ResendLoginEmailCodeReturnType> => runLoginAction<ResendLoginEmailCodeReturnType>({
    action: "LOGIN_MFA_RESEND_CODE",
    toResult: (failure) => ({ success: false, ...failure }),
}, async ({ cookieList, ipAddress, agent, logData }) => {
    const challenge = await loadOpenChallenge(cookieList, logData).catch(async (e) => {
        await loginIpLimit.consume(ipAddress, IpPenalty.failedAttempt, agent);
        throw e;
    });
    if (!challenge.methods.includes("email")) {
        throw new AuthenticationException("Email is not an allowed method of this login challenge", "AuthenticationFailed", LogDebugLevel.WARNING, logData);
    }

    // Count the resend atomically on the challenge
    const counted = await prisma.loginChallenge.updateMany({
        where: {
            id: challenge.id,
            resendCount: { lt: AuthConfig.loginChallenge.maxResends },
            ...openChallengeWhere(),
        },
        data: { resendCount: { increment: 1 } },
    });
    if (counted.count !== 1) {
        await loginIpLimit.consume(ipAddress, IpPenalty.failedAttempt, agent);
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
    await prisma.loginChallenge.updateMany({
        where: { id: challenge.id, ...openChallengeWhere() },
        data: { codeHash },
    });

    await logSecurityAuditEntry({
        ...logData,
        success: true,
        debugLevel: LogDebugLevel.INFO,
        action: "LOGIN_MFA_RESEND_CODE",
        details: "Login email code re-sent",
    });
    return { success: true };
});
