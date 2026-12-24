"use server";

import { prisma } from "@/lib/db";
import { sha256Hash } from "@/dal/auth/shared/crypto";
import { logSecurityAuditEntry } from "@/dal/auth/shared/audit";
import { type UserAgent } from "@/dal/auth/shared/request";
import { LogDebugLevel } from "@/dal/auth/shared/LogDebugLevel.enum";
import dayjs from "@/lib/dayjs";

export type ValidateResetTokenResult = { valid: true } | { valid: false };

export type ValidateTokenLogContext = {
    ipAddress: string;
    userAgent: UserAgent;
};

export const validatePasswordResetToken = async (
    token: string,
    logContext?: ValidateTokenLogContext
): Promise<ValidateResetTokenResult> => {
    const tokenHash = sha256Hash(token);

    const record = await prisma.passwordResetToken.findFirst({
        where: { tokenHash },
    });

    if (!record || record.usedAt !== null) {
        if (logContext) {
            await logSecurityAuditEntry({
                action: "PASSWORD_RESET_VALIDATE",
                success: false,
                debugLevel: LogDebugLevel.WARNING,
                ipAddress: logContext.ipAddress,
                userAgent: logContext.userAgent,
                details: record !== null
                    ? "Password reset token already used"
                    : "Password reset token not found",
            });
        }
        return { valid: false };
    }

    if (record.endOfLive < new Date()) {
        const secondsExpired = dayjs().diff(dayjs(record.endOfLive), "second");
        if (logContext) {
            await logSecurityAuditEntry({
                action: "PASSWORD_RESET_VALIDATE",
                success: false,
                debugLevel: LogDebugLevel.INFO,
                ipAddress: logContext.ipAddress,
                userAgent: logContext.userAgent,
                userId: record.userId,
                organisationId: record.organisationId,
                details: `Password reset token expired (${secondsExpired}s ago)`,
            });
        }
        return { valid: false };
    }

    return { valid: true };
};
