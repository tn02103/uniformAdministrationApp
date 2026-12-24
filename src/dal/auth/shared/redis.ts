import Redis from 'ioredis';

/** Longest pause between two reconnect attempts. */
export const REDIS_MAX_RETRY_DELAY_MS = 5000;

/**
 * Reconnect delay: 200ms, 400ms, ... capped at REDIS_MAX_RETRY_DELAY_MS.
 * Never gives up, so the app returns to Redis on its own after a Redis restart.
 */
export const redisRetryStrategy = (times: number): number =>
    Math.min(times * 200, REDIS_MAX_RETRY_DELAY_MS);

let redis: Redis | null = null;
const redisEnabled = process.env.REDIS_ENABLED === 'true';

if (redisEnabled) {
    if (process.env.REDIS_HOST) {
        let wasReady = false;
        redis = new Redis({
            host: process.env.REDIS_HOST,
            port: parseInt(process.env.REDIS_PORT || '6379'),
            password: process.env.REDIS_PASSWORD || undefined,
            lazyConnect: true,
            retryStrategy: redisRetryStrategy,
            // Fail fast while disconnected: callers fall back to memory instead of waiting for a reconnect.
            enableOfflineQueue: false,
            maxRetriesPerRequest: 1,
            connectTimeout: 5000,
        });

        redis.on('error', (error) => {
            // Only logged while connected; reconnect attempts would flood the log.
            if (wasReady) {
                console.error('Redis connection error:', error.message);
            }
        });

        redis.on('ready', () => {
            wasReady = true;
            console.info('Redis connected successfully');
        });

        redis.on('close', () => {
            if (wasReady) {
                wasReady = false;
                console.warn('Redis connection closed. Reconnecting in the background; features using Redis fall back until then.');
            }
        });

        redis.connect().catch((error) => {
            console.error('Redis: Failed to establish initial connection:', error.message);
            console.error('Redis: Application continues without Redis and keeps retrying in the background');
        });
    } else {
        console.error('Redis: REDIS_ENABLED is true but REDIS_HOST is not set');
    }
}

/**
 * Check if Redis is available and connected
 */
export const isRedisAvailable = (): boolean => {
    if (!redisEnabled) return false;
    if (!redis) return false;
    return redis.status === 'ready';
};

export { redis };
