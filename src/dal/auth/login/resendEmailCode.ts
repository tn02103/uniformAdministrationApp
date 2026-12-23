import { AuthenticationException, AuthenticationExceptionData } from "@/errors/Authentication";
import { prisma } from "@/lib/db";
import { cookies, headers } from "next/headers";
import { userAgent } from "next/server";
import { AuthConfig } from "../config";
import { getIPAddress, logSecurityAuditEntry, UserAgent } from "../helper";
import { LogDebugLevel } from "../LogDebugLevel.enum";
import { ChallengeClosedException, createAndSendEmailCode, deleteChallengeCookie, loadOpenChallenge, openChallengeWhere } from "./challenge";
import { IpPenalty, loginIpLimit } from "./limits";

export type ResendLoginEmailCodeReturnType = { success: true } | {
    success: false;
    exceptionType: "AuthenticationFailed" | "TooManyRequests" | "UnknownError";
    /** The challenge is gone: the user has to restart the login with the password */
    restartLogin?: boolean;
};

/**
 * Sends a new email code for the login challenge of the challenge cookie. Also used when the user switches from
 * TOTP to email. The new code replaces the old one; the attempts of the challenge are NOT reset.
 * Limited per challenge (`maxResends`) and per user (email sends).
 */
export const ResendLoginEmailCode = async (): Promise<ResendLoginEmailCodeReturnType> => {
    const cookieList = await cookies();
    try {
        const headerList = await headers();
        const ipAddress = getIPAddress(headerList);
        const agent: UserAgent = userAgent({ headers: headerList });
        const logData: AuthenticationExceptionData = { ipAddress, userAgent: agent };

        if (await loginIpLimit.isReached(ipAddress)) {
            throw new AuthenticationException("Too many requests from this IP address", "TooManyRequests", LogDebugLevel.WARNING, logData);
        }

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
    } catch (e) {
        if (!(e instanceof AuthenticationException)) {
            console.error("Uncaught error while resending the login email code:", e);
            return { success: false, exceptionType: "UnknownError" };
        }

        if (e.exceptionType !== "TooManyRequests") {
            await logSecurityAuditEntry({
                ...e.data,
                success: false,
                debugLevel: e.debugLevel,
                action: "LOGIN_MFA_RESEND_CODE",
                details: e.message,
            });
        }
        if (e instanceof ChallengeClosedException) {
            deleteChallengeCookie(cookieList);
            return { success: false, exceptionType: "AuthenticationFailed", restartLogin: true };
        }
        return {
            success: false,
            exceptionType: e.exceptionType as "AuthenticationFailed" | "TooManyRequests" | "UnknownError",
        };
    }
}
