import { createHash, timingSafeEqual } from "node:crypto";

/** A shorter CRON_SECRET is treated as not configured. Generate one with `openssl rand -hex 32`. */
export const CRON_SECRET_MIN_LENGTH = 32;

export type CronAuthorization = "authorized" | "unauthorized" | "not-configured";

/**
 * Checks the `Authorization: Bearer <CRON_SECRET>` header of a cron request.
 * Fails closed: without a CRON_SECRET of at least CRON_SECRET_MIN_LENGTH characters no request is authorized.
 * Both values are hashed before the constant-time comparison, so neither content nor length leaks through timing.
 */
export const authorizeCronRequest = (
    authorizationHeader: string | null,
    secret: string | undefined = process.env.CRON_SECRET,
): CronAuthorization => {
    if (!secret || secret.length < CRON_SECRET_MIN_LENGTH) {
        return "not-configured";
    }
    const prefix = "Bearer ";
    if (!authorizationHeader?.startsWith(prefix)) {
        return "unauthorized";
    }
    const hash = (value: string) => createHash("sha256").update(value).digest();
    return timingSafeEqual(hash(authorizationHeader.slice(prefix.length)), hash(secret))
        ? "authorized"
        : "unauthorized";
};
