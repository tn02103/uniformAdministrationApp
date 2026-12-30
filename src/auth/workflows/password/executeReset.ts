import dayjs from "@/lib/dayjs";
import { sendPasswordChangedEmail } from "@/lib/email/passwordChangedEmail";
import { ResetPasswordDALSchema, ResetPasswordDALType } from "@/zod/auth";
import * as Limits from "../../shared/limits";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { getClientInfo } from "../../shared/request";
import { validatePasswordResetToken } from "./validateResetToken";
import { AuditLogs, Db, PasswordResetTokens, Sessions, Users } from "../../data";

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
        await Limits.PasswordResetExecuteIp.consume(ipAddress);
    } catch {
        console.warn("executePasswordReset: rate limit exceeded", { ipAddress });
        return { success: false, error: "tooManyRequests" };
    }

    const parsed = ResetPasswordDALSchema.safeParse(data);
    if (!parsed.success) {
        await AuditLogs.logSecurityEntry({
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
    const passwordHash = await Users.hashPassword(newPassword);

    // Capture context from within the transaction for richer log entries
    let logUserId: string | undefined;
    let logOrganisationId: string | undefined;
    let logEndOfLive: Date | undefined;
    let replayAttack = false;

    try {
        await Db.transaction(async (tx) => {
            const resetRecord = await PasswordResetTokens.find(token, tx);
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
            if (!await PasswordResetTokens.consume(tx, resetRecord.id)) throw new ResetTokenError("tokenInvalid");

            const { userId, organisationId } = resetRecord;
            await Users.setPassword(tx, { userId, organisationId, passwordHash });
            await Sessions.end(tx, { userId, organisationId }, "PASSWORD_RESET");
        });
    } catch (e) {
        if (e instanceof ResetTokenError) {
            if (replayAttack) {
                await AuditLogs.logSecurityEntry({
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
                await AuditLogs.logSecurityEntry({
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
                await AuditLogs.logSecurityEntry({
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
        await AuditLogs.logSecurityEntry({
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

    await AuditLogs.logSecurityEntry({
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
