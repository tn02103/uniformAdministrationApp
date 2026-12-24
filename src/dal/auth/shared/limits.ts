import { AuthConfig } from "./config";
import { createIpLimit } from "./ipLimit";
import { createRateLimiter, isLimitReached, RateLimiter, RateLimiterRes, scopedKey } from "./rateLimiter";

/*
 * All rate limits of the auth workflows.
 * Stored in Redis when available (shared by all instances), otherwise in memory (see ./rateLimiter).
 */

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type LimitResult = {
    allowed: boolean;
    /** true only for the first request that exceeded a limit in its window (log / notify once) */
    firstHit: boolean;
};

const consumeAll = async (limiters: RateLimiter[], key: string): Promise<LimitResult> => {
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

// ########## LOGIN ##########
/** Shared by the password step, the MFA step and the email resend */
export const loginIpLimit = createIpLimit({
    keyPrefix: "login_ip",
    points: 15, // 15 failed attempts allowed
    duration: 5 * MINUTE,
    action: "LOGIN_ATTEMPT",
    limitReachedDetails: "IP temporarily blocked due to too many failed login attempts",
});

/** Points a failed login request costs on the IP limit */
export const LoginIpPenalty = {
    /** request did not pass the schema (no regular client sends it) */
    invalidInput: 2,
    /** organisation does not exist: someone is guessing organisation ids */
    unknownOrganisation: 5,
    /** wrong password or code, unknown user, unusable challenge. Same cost, so a response does not reveal which */
    failedAttempt: 1,
} as const;

/** Challenge creation per user: identical for email and TOTP users */
const challengeCreationLimiters = [
    createRateLimiter({ keyPrefix: "login_challenge_15m", points: 5, duration: 15 * MINUTE }),
    createRateLimiter({ keyPrefix: "login_challenge_day", points: 20, duration: DAY }),
];
/** Email code sends per user: new challenges and resends */
const emailSendLimiters = [
    createRateLimiter({ keyPrefix: "login_email_15m", points: 5, duration: 15 * MINUTE }),
    createRateLimiter({ keyPrefix: "login_email_day", points: 20, duration: DAY }),
];
/** Failed attempts (password or MFA code) per user */
const userFailureLimiter = createRateLimiter({ keyPrefix: "login_user_failures", points: 10, duration: 15 * MINUTE });

export const consumeChallengeCreationLimit = (userId: string) => consumeAll(challengeCreationLimiters, userId);
export const consumeEmailSendLimit = (userId: string) => consumeAll(emailSendLimiters, userId);

/** true if the user has no failed-attempt points left. Does not consume points. */
export const isUserFailureLimitReached = (userId: string): Promise<boolean> => isLimitReached(userFailureLimiter, userId);
export const consumeUserFailureLimit = (userId: string) => consumeAll([userFailureLimiter], userId);

/** Test helper: removes all per-user counters of a user. */
export const resetUserLoginLimits = async (userId: string) => {
    await Promise.all(
        [...challengeCreationLimiters, ...emailSendLimiters, userFailureLimiter].map(l => l.delete(userId))
    );
}

// ########## REFRESH ##########
export const refreshIpLimit = createIpLimit({
    keyPrefix: "refresh_ip",
    points: 15, // 15 failed attempts allowed
    duration: 15 * MINUTE,
    action: "REFRESH_ACCESS_TOKEN",
    limitReachedDetails: "IP limit reached: IP temporarily blocked due to too many failed refresh attempts",
});

/** Points a failed refresh costs on the IP limit */
export const RefreshIpPenalty = {
    /** no refresh cookie: the cookie expired or a client without login calls the endpoint */
    missingCookie: 2,
    /** no token with this hash: an old cookie, or someone is guessing tokens */
    unknownToken: 5,
    /** the device check failed */
    failedCheck: 1,
} as const;

/** Developer emails on confirmed token reuse */
const reuseAlertUserLimiter = createRateLimiter({
    keyPrefix: "reuse_alert_user",
    points: AuthConfig.refresh.reuseAlertThrottle.perUserPerHour,
    duration: HOUR,
});
const reuseAlertTotalLimiter = createRateLimiter({
    keyPrefix: "reuse_alert_total",
    points: AuthConfig.refresh.reuseAlertThrottle.totalPerHour,
    duration: HOUR,
});
const REUSE_ALERT_TOTAL_KEY = "all";

/** True if both the user's and the total email budget have points left; then one point of each is consumed. */
export const consumeReuseAlertBudget = async (userId: string): Promise<boolean> => {
    const [userLimitReached, totalLimitReached] = await Promise.all([
        isLimitReached(reuseAlertUserLimiter, userId),
        isLimitReached(reuseAlertTotalLimiter, REUSE_ALERT_TOTAL_KEY),
    ]);
    if (userLimitReached || totalLimitReached) {
        return false;
    }
    // consumed only when the email is sent; a parallel detection may slip through between get and consume (at most one extra email)
    await Promise.all([
        reuseAlertUserLimiter.consume(userId).catch(() => undefined),
        reuseAlertTotalLimiter.consume(REUSE_ALERT_TOTAL_KEY).catch(() => undefined),
    ]);
    return true;
}

/** Test only: resets the developer email budget of a user and the total budget. */
export const __resetReuseAlertThrottleForTests = (userId: string) => Promise.all([
    reuseAlertUserLimiter.delete(userId),
    reuseAlertTotalLimiter.delete(REUSE_ALERT_TOTAL_KEY),
]);

// ########## PASSWORD ##########
/** Wrong current passwords per user */
const changePasswordLimiter = createRateLimiter({ keyPrefix: "change_password_user", points: 5, duration: 15 * MINUTE });
export const isChangePasswordLimitReached = (userId: string) => isLimitReached(changePasswordLimiter, userId);
export const consumeChangePasswordLimit = (userId: string) => changePasswordLimiter.consume(userId);

/** Forced password changes per user, successful or not */
const forcedChangePasswordLimiter = createRateLimiter({ keyPrefix: "forced_change_password_user", points: 5, duration: 15 * MINUTE });
export const isForcedChangePasswordLimitReached = (userId: string) => isLimitReached(forcedChangePasswordLimiter, userId);
export const consumeForcedChangePasswordLimit = (userId: string) => forcedChangePasswordLimiter.consume(userId);

/** Every request counts. Rejects if the limit is exceeded: one atomic call, no race between check and consume. */
const passwordResetRequestIpLimiter = createRateLimiter({ keyPrefix: "password_reset_request_ip", points: 5, duration: HOUR });
export const consumePasswordResetRequestIpLimit = (ipAddress: string) => passwordResetRequestIpLimiter.consume(ipAddress, 1);

/** Reset emails per organisation + email address: prevents flooding a mailbox from many IPs. */
const passwordResetEmailLimiter = createRateLimiter({ keyPrefix: "password_reset_request_email", points: 3, duration: HOUR });
export const consumePasswordResetEmailLimit = (organisationId: string, email: string) =>
    consumeAll([passwordResetEmailLimiter], scopedKey(organisationId, email));

/** Protects against guessing reset tokens. Every request counts. Rejects if the limit is exceeded. */
const passwordResetExecuteIpLimiter = createRateLimiter({ keyPrefix: "password_reset_execute_ip", points: 10, duration: 15 * MINUTE });
export const consumePasswordResetExecuteIpLimit = (ipAddress: string) => passwordResetExecuteIpLimiter.consume(ipAddress, 1);
