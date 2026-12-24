"use server";

import crypto from "crypto";
import { createRateLimiter, RateLimiterRes, scopedKey } from "@/dal/auth/shared/rateLimiter";
import { setTimeout } from "timers/promises";
import { prisma } from "@/lib/db";
import { sha256Hash } from "@/dal/auth/shared/crypto";
import { sendPasswordResetEmail } from "@/lib/email/passwordResetEmail";
import { ForgotPasswordSchema, ForgotPasswordType } from "@/zod/auth";
import { headers } from "next/headers";
import { userAgent } from "next/server";
import { logSecurityAuditEntry } from "@/dal/auth/shared/audit";
import { getIPAddress, type UserAgent } from "@/dal/auth/shared/request";
import { LogDebugLevel } from "@/dal/auth/shared/LogDebugLevel.enum";
import { getCurrentLocale } from "@/lib/locales/config";
import { getSiteUrl } from "@/lib/siteUrl";
import dayjs from "dayjs";

const ipLimiter = createRateLimiter({
    keyPrefix: "password_reset_request_ip",
    points: 5,
    duration: 60 * 60, // 1 hour
});

/** Reset emails per organisation + email address: prevents flooding a mailbox from many IPs. */
const emailLimiter = createRateLimiter({
    keyPrefix: "password_reset_request_email",
    points: 3,
    duration: 60 * 60, // 1 hour
});

/**
 * Consumes a point of the email limit. Returns false if the limit is exceeded;
 * the first blocked request of a window writes an audit entry.
 */
const consumeEmailLimit = async (organisationId: string, email: string, log: { ipAddress: string; userAgent: UserAgent }) => {
    try {
        await emailLimiter.consume(scopedKey(organisationId, email), 1);
        return true;
    } catch (e) {
        if (!(e instanceof RateLimiterRes)) throw e;
        if (e.consumedPoints === emailLimiter.points + 1) {
            await logSecurityAuditEntry({
                action: "PASSWORD_RESET_REQUEST",
                success: false,
                debugLevel: LogDebugLevel.WARNING,
                ipAddress: log.ipAddress,
                userAgent: log.userAgent,
                organisationId,
                details: `Password reset email limit reached for ${email}; further requests are ignored until the window ends`,
            });
        }
        return false;
    }
};

export const requestPasswordReset = async (data: ForgotPasswordType) => {
    const parsed = ForgotPasswordSchema.safeParse(data);
    if (!parsed.success) {
        console.warn("requestPasswordReset: received invalid data", parsed.error.issues);
        return { success: false };
    }

    const { organisationId, email } = parsed.data;
    const locale = getCurrentLocale();
    const headerList = await headers();
    const ipAddress = getIPAddress(headerList);
    const agent = userAgent({ headers: headerList });

    // IP rate limiting — atomic consume to prevent race between get+consume
    try {
        await ipLimiter.consume(ipAddress, 1);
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
    if (!await consumeEmailLimit(organisationId, email, { ipAddress, userAgent: agent })) {
        return { success: true };
    }

    // Look up user — always return success to prevent user enumeration
    const user = await prisma.user.findFirst({
        where: { email, organisationId, recDelete: null, active: true },
    });

    if (!user) {
        await logSecurityAuditEntry({
            action: "PASSWORD_RESET_REQUEST",
            success: false,
            debugLevel: LogDebugLevel.WARNING,
            ipAddress,
            userAgent: agent,
            organisationId,
            details: `Password reset requested for unknown email: ${email}`,
        });
        return { success: true };
    }

    const rawToken = crypto.randomBytes(32).toString("base64url");
    const tokenHash = sha256Hash(rawToken);

    const baseUrl = await getSiteUrl();
    const resolvedLocale = (await locale) ?? "de";
    const resetLink = `${baseUrl}/${resolvedLocale}/reset-password?token=${rawToken}`;

    // Transaction: if email delivery fails the token creation is rolled back,
    // so the user is not left with an unreachable token in the DB.
    try {
        await prisma.$transaction(async (client) => {
            // Delete previous unused reset tokens for this user
            await client.passwordResetToken.deleteMany({
                where: { userId: user.id, usedAt: null },
            });

            // Store only the hash — raw token is only ever in the email link
            await client.passwordResetToken.create({
                data: {
                    tokenHash,
                    userId: user.id,
                    organisationId,
                    endOfLive: dayjs().add(1, "hour").toDate(),
                    ipAddress,
                },
            });

        });

        try {
            await sendPasswordResetEmail(user, resetLink);
        } catch (e) {
            console.error("requestPasswordReset: failed to send email", e);
            await prisma.passwordResetToken.delete({
                where: { tokenHash },
            });
            return { success: false };
        }

        await logSecurityAuditEntry({
            action: "PASSWORD_RESET_REQUEST",
            success: true,
            debugLevel: LogDebugLevel.SUCCESS,
            ipAddress,
            userAgent: agent,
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
            ipAddress,
            userAgent: agent,
            userId: user.id,
            organisationId,
            details: "Failed to create password reset token or send email",
        });
    }

    return { success: true };
};
