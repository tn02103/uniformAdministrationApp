import dayjs from "@/lib/dayjs";
import { prisma } from "@/lib/db";
import { sendPasswordChangedEmail } from "@/lib/email/passwordChangedEmail";
import { ResetPasswordDALSchema, ResetPasswordDALType } from "@/zod/auth";
import { consumePasswordResetToken, findPasswordResetToken } from "../../data/passwordResetToken";
import { endSessions } from "../../data/session";
import { hashPassword, setPassword } from "../../data/user";
import { logSecurityAuditEntry } from "../../shared/audit";
import { consumePasswordResetExecuteIpLimit } from "../../shared/limits";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { getClientInfo } from "../../shared/request";
import { validatePasswordResetToken } from "./validateResetToken";

class ResetTokenError extends Error {
    constructor(public readonly code: "tokenInvalid" | "tokenExpired") {
        super(code);
    }
}

/** Sets a new password with the token of the reset email and ends all sessions of the user. */
export const executePasswordReset = async (data: ResetPasswordDALType) => {
    const { ipAddress, agent } = await getClientInfo();

    // IP rate limiting — protects against brute-forcing tokens via the server action
    try {
        await consumePasswordResetExecuteIpLimit(ipAddress);
    } catch {
        console.warn("executePasswordReset: rate limit exceeded", { ipAddress });
        return { success: false, error: "tooManyRequests" };
    }

    const parsed = ResetPasswordDALSchema.safeParse(data);
    if (!parsed.success) {
        await logSecurityAuditEntry({
            action: "PASSWORD_RESET_EXECUTE",
            success: false,
            debugLevel: LogDebugLevel.WARNING,
            ipAddress,
            userAgent: agent,
            details: "Password reset attempted with invalid schema",
        });
        return { success: false, error: "validation" };
    }

    const { token, newPassword } = parsed.data;
    const logContext = { ipAddress, userAgent: agent };

    // Pre-validate for a fast early exit before the expensive bcrypt + transaction
    const validation = await validatePasswordResetToken(token, logContext);
    if (!validation.valid) {
        return { success: false, error: "tokenInvalid" };
    }

    // Hash the password before opening the transaction to avoid holding a DB
    // connection during the CPU-intensive bcrypt operation.
    const passwordHash = await hashPassword(newPassword);

    // Capture context from within the transaction for richer log entries
    let logUserId: string | undefined;
    let logOrganisationId: string | undefined;
    let logEndOfLive: Date | undefined;
    let replayAttack = false;

    try {
        await prisma.$transaction(async (tx) => {
            const resetRecord = await findPasswordResetToken(token, tx);
            if (!resetRecord) throw new ResetTokenError("tokenInvalid");

            logUserId = resetRecord.userId;
            logOrganisationId = resetRecord.organisationId;
            logEndOfLive = resetRecord.endOfLive;

            if (resetRecord.endOfLive < new Date()) throw new ResetTokenError("tokenExpired");
            if (resetRecord.usedAt !== null) {
                replayAttack = true;
                throw new ResetTokenError("tokenInvalid");
            }

            // Atomically mark as used — concurrent requests with the same token
            // are rejected even inside the same transaction.
            if (!await consumePasswordResetToken(tx, resetRecord.id)) throw new ResetTokenError("tokenInvalid");

            const { userId, organisationId } = resetRecord;
            await setPassword(tx, { userId, organisationId, passwordHash });
            await endSessions(tx, { userId, organisationId }, "PASSWORD_RESET");
        });
    } catch (e) {
        if (e instanceof ResetTokenError) {
            if (replayAttack) {
                await logSecurityAuditEntry({
                    action: "PASSWORD_RESET_EXECUTE",
                    success: false,
                    debugLevel: LogDebugLevel.CRITICAL,
                    ipAddress,
                    userAgent: agent,
                    userId: logUserId,
                    organisationId: logOrganisationId,
                    details: "Password reset possible replay attack detected: token already used",
                });
            } else if (e.code === "tokenExpired") {
                const secondsExpired = logEndOfLive ? dayjs().diff(dayjs(logEndOfLive), "second") : -1;
                await logSecurityAuditEntry({
                    action: "PASSWORD_RESET_EXECUTE",
                    success: false,
                    debugLevel: LogDebugLevel.INFO,
                    ipAddress,
                    userAgent: agent,
                    userId: logUserId,
                    organisationId: logOrganisationId,
                    details: `Password reset token expired in transaction (${secondsExpired}s ago)`,
                });
            } else {
                await logSecurityAuditEntry({
                    action: "PASSWORD_RESET_EXECUTE",
                    success: false,
                    debugLevel: LogDebugLevel.WARNING,
                    ipAddress,
                    userAgent: agent,
                    userId: logUserId,
                    organisationId: logOrganisationId,
                    details: "Password reset failed: token invalid or concurrent attempt detected",
                });
            }
            return { success: false, error: "tokenInvalid" };
        }
        await logSecurityAuditEntry({
            action: "PASSWORD_RESET_EXECUTE",
            success: false,
            debugLevel: LogDebugLevel.WARNING,
            ipAddress,
            userAgent: agent,
            userId: logUserId,
            organisationId: logOrganisationId,
            details: "Unexpected error during password reset transaction",
        });
        throw e;
    }

    await logSecurityAuditEntry({
        action: "PASSWORD_RESET_EXECUTE",
        success: true,
        debugLevel: LogDebugLevel.SUCCESS,
        ipAddress,
        userAgent: agent,
        userId: logUserId,
        organisationId: logOrganisationId,
        details: "Password reset successful: password updated, tokens revoked, sessions invalidated",
    });

    if (logUserId) {
        void sendPasswordChangedEmail(logUserId, "reset").catch((e) =>
            console.error("executePasswordReset: failed to send password changed notification", e)
        );
    }

    return { success: true };
};
