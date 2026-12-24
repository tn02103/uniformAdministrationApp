import { AuthenticationExceptionData } from "@/errors/Authentication";
import { prisma } from "@/lib/db";
import { sendUserBlockedEmail } from "@/lib/email/userBlockedEmail";
import { logSecurityAuditEntry } from "../../shared/audit";
import { revokedTokenData } from "../../data/revocation";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { burnedChallengeData, notClosedChallengeWhere } from "../../data/loginChallenge";
import { consumeUserFailureLimit } from "../../shared/limits";

/** Failed attempts at which the account is locked (a locked user: active = false and failedLoginCount ≥ this) */
export const LOCKOUT_THRESHOLD = 10;

export type FailedAttemptSource = "password" | "mfa";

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
    userId: string,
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

    const updatedUser = await prisma.user.update({
        where: { id: userId },
        data: { failedLoginCount: { increment: 1 } },
    });
    if (updatedUser.failedLoginCount < LOCKOUT_THRESHOLD || !updatedUser.active) {
        return { locked: false };
    }

    await prisma.$transaction([
        prisma.user.update({
            where: { id: userId },
            data: { active: false },
        }),
        prisma.refreshToken.updateMany({
            where: { userId, status: "active" },
            data: revokedTokenData("USER_LOCKED"),
        }),
        prisma.session.updateMany({
            where: { userId, valid: true },
            data: { valid: false },
        }),
        prisma.loginChallenge.updateMany({
            where: { userId, ...notClosedChallengeWhere },
            data: burnedChallengeData(),
        }),
    ]);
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
