import { prisma } from "@/lib/db";
import { sendPasswordChangedEmail } from "@/lib/email/passwordChangedEmail";
import { endSessions } from "../../data/session";
import { hashPassword, setPassword } from "../../data/user";
import { logSecurityAuditEntry } from "../../shared/audit";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { UserAgent } from "../../shared/request";

/**
 * Shared post-authorisation steps for password change flows.
 * NOT exported from index.ts — internal helper only.
 *
 * - Hashes `newPassword` with bcrypt (12 rounds)
 * - DB transaction: updates password + clears changePasswordOnLogin flag,
 *   invalidates other sessions, revokes their active refresh tokens (PASSWORD_CHANGE)
 * - Writes a security audit log entry
 * - Sends a password-changed notification email (fire-and-forget)
 *
 * @param user - The user whose password is being changed
 * @param newPassword - The plaintext new password to hash and store
 * @param currentSessionId - The caller's current session ID (kept alive); pass undefined to invalidate all sessions
 * @param auditAction - The audit log action string (e.g. "CHANGE_PASSWORD", "FORCED_CHANGE_PASSWORD")
 * @param ipAddress - The caller's IP address for audit logging
 * @param agent - The caller's user-agent for audit logging
 */
export const applyPasswordChange = async (
    { id: userId, organisationId }: { id: string; organisationId: string },
    newPassword: string,
    currentSessionId: string | undefined,
    auditAction: "CHANGE_PASSWORD" | "FORCED_CHANGE_PASSWORD",
    ipAddress: string,
    agent: UserAgent,
): Promise<void> => {
    const passwordHash = await hashPassword(newPassword);

    await prisma.$transaction(async (tx) => {
        await setPassword(tx, { userId, organisationId, passwordHash, changePasswordOnLogin: false });
        await endSessions(tx, { userId, organisationId, exceptSessionId: currentSessionId }, "PASSWORD_CHANGE");
    });

    await logSecurityAuditEntry({
        action: auditAction,
        debugLevel: LogDebugLevel.SUCCESS,
        userId,
        success: true,
        ipAddress,
        userAgent: agent,
        details: "Password changed successfully",
    });

    void sendPasswordChangedEmail(userId, "change").catch((e) =>
        console.error("applyPasswordChange: failed to send password changed notification", e)
    );
};
