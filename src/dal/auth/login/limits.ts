import { RateLimiterMemory, RateLimiterRes } from "rate-limiter-flexible";
import { logSecurityAuditEntry, UserAgent } from "../helper";
import { LogDebugLevel } from "../LogDebugLeve.enum";

/*
 * Rate limits of the login flow.
 * In-memory stand-ins until the Redis-backed limiter of #510 replaces the internals:
 * call sites stay the same, only this file changes.
 */

// ##### IP limit (shared by the password step, the MFA step and the email resend) #####
const ipLimiter = new RateLimiterMemory({
    keyPrefix: "login_ip",
    points: 15, // 15 failed attempts allowed
    duration: 60 * 5, // reset after 5 minutes
});

/** true if the IP has no points left. Does not consume points. */
export const isIpLimitReached = async (ipAddress: string): Promise<boolean> => {
    const limit = await ipLimiter.get(ipAddress);
    return !!limit && limit.remainingPoints <= 0;
}

/** Consumes IP points for a failed request. Writes one audit entry when the limit is reached. */
export const consumeIpLimit = async (ipAddress: string, points: number, userAgent: UserAgent, deviceId?: string) => {
    const logLimitReached = () => logSecurityAuditEntry({
        success: false,
        debugLevel: LogDebugLevel.WARNING,
        ipAddress,
        details: "IP temporarily blocked due to too many failed login attempts",
        action: "LOGIN_ATTEMPT",
        userAgent,
        deviceId,
    });
    return ipLimiter.consume(ipAddress, points)
        .then((limit) => {
            if (limit.remainingPoints <= 0) {
                return logLimitReached();
            }
        }).catch((e) => {
            // only the request that crosses the limit logs, not every blocked request
            if (e instanceof RateLimiterRes && e.consumedPoints - points < ipLimiter.points) {
                return logLimitReached();
            }
        });
}

// ##### Per-user limits #####
type LimitResult = {
    allowed: boolean;
    /** true only for the first request that exceeded a limit in its window (log / notify once) */
    firstHit: boolean;
};

const consumeAll = async (limiters: RateLimiterMemory[], key: string): Promise<LimitResult> => {
    let allowed = true;
    let firstHit = false;
    for (const limiter of limiters) {
        try {
            await limiter.consume(key, 1);
        } catch (e) {
            if (!(e instanceof RateLimiterRes)) throw e;
            allowed = false;
            if (e.consumedPoints === limiter.points + 1) {
                firstHit = true;
            }
        }
    }
    return { allowed, firstHit };
}

/** Challenge creation per user: identical for email and TOTP users */
const challengeCreationLimiters = [
    new RateLimiterMemory({ keyPrefix: "login_challenge_15m", points: 5, duration: 15 * 60 }),
    new RateLimiterMemory({ keyPrefix: "login_challenge_day", points: 20, duration: 24 * 60 * 60 }),
];
/** Email code sends per user: new challenges and resends */
const emailSendLimiters = [
    new RateLimiterMemory({ keyPrefix: "login_email_15m", points: 5, duration: 15 * 60 }),
    new RateLimiterMemory({ keyPrefix: "login_email_day", points: 20, duration: 24 * 60 * 60 }),
];
/** Failed attempts (password or MFA code) per user */
const userFailureLimiter = new RateLimiterMemory({ keyPrefix: "login_user_failures", points: 10, duration: 15 * 60 });

export const consumeChallengeCreationLimit = (userId: string) => consumeAll(challengeCreationLimiters, userId);
export const consumeEmailSendLimit = (userId: string) => consumeAll(emailSendLimiters, userId);

/** true if the user has no failed-attempt points left. Does not consume points. */
export const isUserFailureLimitReached = async (userId: string): Promise<boolean> => {
    const limit = await userFailureLimiter.get(userId);
    return !!limit && limit.remainingPoints <= 0;
}
export const consumeUserFailureLimit = (userId: string) => consumeAll([userFailureLimiter], userId);

/** Test helper: removes all per-user counters of a user. */
export const resetUserLoginLimits = async (userId: string) => {
    await Promise.all(
        [...challengeCreationLimiters, ...emailSendLimiters, userFailureLimiter].map(l => l.delete(userId))
    );
}
