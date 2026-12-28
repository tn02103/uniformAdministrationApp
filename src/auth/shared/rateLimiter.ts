import { createHash } from "crypto";
import { RateLimiterMemory, RateLimiterRedis, RateLimiterRes } from "rate-limiter-flexible";
import { isRedisAvailable, redis } from "./redis";

/*
 * Rate limiter abstraction with the same interface for both backends:
 *  - Redis (REDIS_ENABLED=true and connected): counters are shared by all app instances and survive restarts.
 *  - Memory: used when Redis is disabled, not connected, or a Redis command fails. Counters are per instance.
 * Falling back never throws; a warning is logged once per outage.
 *
 * Like rate-limiter-flexible, `consume` resolves with a RateLimiterRes and rejects with a RateLimiterRes
 * when the limit is exceeded, so callers can keep checking `e instanceof RateLimiterRes`.
 */

export type RateLimiterOptions = {
    /** Unique name of the limiter. Part of the Redis key, so two limiters must never share it. */
    keyPrefix: string;
    /** Points allowed per window */
    points: number;
    /** Window in seconds */
    duration: number;
};

export type RateLimiter = {
    readonly keyPrefix: string;
    readonly points: number;
    /** Current state of a key, null if nothing was consumed in the current window. Does not consume points. */
    get: (key: string) => Promise<RateLimiterRes | null>;
    /** Consumes points. Rejects with RateLimiterRes once the limit is exceeded. */
    consume: (key: string, points?: number) => Promise<RateLimiterRes>;
    /** Removes the counter of a key. */
    delete: (key: string) => Promise<boolean>;
};

/** Prefix of every rate limiter key in Redis, to keep them apart from other Redis data (e.g. idempotency:*). */
export const REDIS_KEY_PREFIX = "rl";

const registeredPrefixes = new Set<string>();

// Shared by all limiters: log the fallback once per outage, not for every request.
let usingFallback = false;
const warnFallback = (reason: string, error?: unknown) => {
    if (usingFallback) return;
    usingFallback = true;
    console.warn(
        `RateLimiter: ${reason}. Falling back to in-memory rate limiting: limits are not shared between instances until Redis is back.`,
        ...(error ? [error instanceof Error ? error.message : error] : []),
    );
};
const markRedisUsed = () => {
    if (!usingFallback) return;
    usingFallback = false;
    console.info("RateLimiter: Redis is available again, rate limits are shared again.");
};

const redisEnabled = () => process.env.REDIS_ENABLED === "true";

/**
 * Builds a key that is scoped to an organisation, e.g. for `organisationId + email`.
 * The identifier is trimmed and lower-cased, so different spellings share a counter, and hashed,
 * so no personal data (e.g. email addresses) ends up in Redis.
 */
export const scopedKey = (organisationId: string, identifier: string) =>
    `${organisationId}:${createHash("sha256").update(identifier.trim().toLowerCase()).digest("hex")}`;

export const createRateLimiter = ({ keyPrefix, points, duration }: RateLimiterOptions): RateLimiter => {
    if (registeredPrefixes.has(keyPrefix)) {
        // Two limiters with the same prefix would share their counters in Redis.
        console.warn(`RateLimiter: keyPrefix "${keyPrefix}" is used more than once`);
    }
    registeredPrefixes.add(keyPrefix);

    const memoryLimiter = new RateLimiterMemory({ keyPrefix, points, duration });

    // Created on first use: the Redis client may not exist when the module is loaded.
    let redisLimiter: RateLimiterRedis | null = null;
    const getRedisLimiter = (): RateLimiterRedis | null => {
        if (!redisEnabled()) return null;
        if (!redis || !isRedisAvailable()) {
            warnFallback("Redis is not available");
            return null;
        }
        if (!redisLimiter) {
            redisLimiter = new RateLimiterRedis({
                storeClient: redis,
                keyPrefix: `${REDIS_KEY_PREFIX}:${keyPrefix}`,
                points,
                duration,
                rejectIfRedisNotReady: true,
            });
        }
        return redisLimiter;
    };

    /** Runs the call on Redis, falls back to memory if Redis is not usable. Limit rejections are passed on. */
    const run = async <T>(call: (limiter: RateLimiterMemory | RateLimiterRedis) => Promise<T>): Promise<T> => {
        const limiter = getRedisLimiter();
        if (!limiter) {
            return call(memoryLimiter);
        }
        try {
            const result = await call(limiter);
            markRedisUsed();
            return result;
        } catch (e) {
            if (e instanceof RateLimiterRes) {
                markRedisUsed();
                throw e;
            }
            warnFallback("Redis command failed", e);
            return call(memoryLimiter);
        }
    };

    return {
        keyPrefix,
        points,
        get: (key) => run((l) => l.get(key)),
        consume: (key, consumePoints = 1) => run((l) => l.consume(key, consumePoints)),
        delete: (key) => run((l) => l.delete(key)),
    };
};

/** true if `key` has no points left in the current window. Does not consume points. */
export const isLimitReached = async (limiter: Pick<RateLimiter, "get">, key: string): Promise<boolean> => {
    const state = await limiter.get(key);
    return !!state && state.remainingPoints <= 0;
};

export { RateLimiterRes };
