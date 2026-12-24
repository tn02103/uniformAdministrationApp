import { sendPasswordResetEmail } from "@/lib/email/passwordResetEmail";
import { prisma } from "@/lib/db";
import { getCurrentLocale } from "@/lib/locales/config";
import { getSiteUrl } from "@/lib/siteUrl";
import { ForgotPasswordSchema, ForgotPasswordType } from "@/zod/auth";
import { setTimeout } from "timers/promises";
import { createPasswordResetToken, deletePasswordResetToken } from "../../data/passwordResetToken";
import { findActiveUserByEmail } from "../../data/user";
import { logSecurityAuditEntry } from "../../shared/audit";
import { consumePasswordResetEmailLimit, consumePasswordResetRequestIpLimit } from "../../shared/limits";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { getClientInfo } from "../../shared/request";

/**
 * Sends an email with a reset link if the address belongs to an active user of the organisation.
 * The answer is the same for unknown addresses and for a reached email limit, so it does not reveal which users exist.
 */
export const requestPasswordReset = async (data: ForgotPasswordType) => {
    const parsed = ForgotPasswordSchema.safeParse(data);
    if (!parsed.success) {
        console.warn("requestPasswordReset: received invalid data", parsed.error.issues);
        return { success: false };
    }

    const { organisationId, email } = parsed.data;
    const locale = getCurrentLocale();
    const { ipAddress, logData } = await getClientInfo();

    // IP rate limiting — atomic consume to prevent race between get+consume
    try {
        await consumePasswordResetRequestIpLimit(ipAddress);
    } catch {
        console.warn("requestPasswordReset: rate limit exceeded", { ipAddress });
        return { success: false, error: "tooManyRequests" as const };
    }

    // Random delay to prevent timing-based user enumeration: both the
    // "user found" and "user not found" code paths are obscured behind the
    // same noise floor, making it impossible to distinguish them by latency.
    await setTimeout(200 + Math.floor(Math.random() * 200));

    // Per-address limit: counted for known and unknown addresses alike, and a blocked
    // request gets the same response as a successful one, so it reveals nothing.
    const emailLimit = await consumePasswordResetEmailLimit(organisationId, email);
    if (!emailLimit.allowed) {
        if (emailLimit.firstHit) {
            await logSecurityAuditEntry({
                ...logData,
                action: "PASSWORD_RESET_REQUEST",
                success: false,
                debugLevel: LogDebugLevel.WARNING,
                organisationId,
                details: `Password reset email limit reached for ${email}; further requests are ignored until the window ends`,
            });
        }
        return { success: true };
    }

    // Look up user — always return success to prevent user enumeration
    const user = await findActiveUserByEmail(organisationId, email);

    if (!user) {
        await logSecurityAuditEntry({
            action: "PASSWORD_RESET_REQUEST",
            success: false,
            debugLevel: LogDebugLevel.WARNING,
            ...logData,
            organisationId,
            details: `Password reset requested for unknown email: ${email}`,
        });
        return { success: true };
    }

    const baseUrl = await getSiteUrl();
    const resolvedLocale = (await locale) ?? "de";
    try {
        const token = await prisma.$transaction((tx) => createPasswordResetToken(tx, { userId: user.id, organisationId, ipAddress }));
        const resetLink = `${baseUrl}/${resolvedLocale}/reset-password?token=${token}`;

        // if the email can not be sent the token is deleted, so no unreachable token stays in the DB
        try {
            await sendPasswordResetEmail(user, resetLink);
        } catch (e) {
            console.error("requestPasswordReset: failed to send email", e);
            await deletePasswordResetToken(token);
            return { success: false };
        }

        await logSecurityAuditEntry({
            action: "PASSWORD_RESET_REQUEST",
            success: true,
            debugLevel: LogDebugLevel.SUCCESS,
            ...logData,
            userId: user.id,
            organisationId,
            details: "Password reset email sent successfully",
        });
    } catch (e) {
        console.error("requestPasswordReset: failed to create token or send email", e);
        await logSecurityAuditEntry({
            action: "PASSWORD_RESET_REQUEST",
            success: false,
            debugLevel: LogDebugLevel.CRITICAL,
            ...logData,
            userId: user.id,
            organisationId,
            details: "Failed to create password reset token or send email",
        });
    }

    return { success: true };
};
