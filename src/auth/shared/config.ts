import { AuthClientConfig } from "@/auth/client/clientConfig";

// ########## CONFIG ##########
export const AuthConfig = {
    deviceCookie: process.env.AUTH_DEVICE_COOKIE_NAME ?? "deviceToken",
    refreshTokenCookie: process.env.AUTH_REFRESH_COOKIE_NAME ?? "refreshToken",
    /** httpOnly cookie `<challengeId>.<secret>` that binds a pre-auth login challenge to the browser (#755) */
    challengeCookie: process.env.AUTH_CHALLENGE_COOKIE_NAME ?? "loginChallenge",
    loginChallenge: {
        lifetimeMinutes: 10,
        /** Code attempts per challenge; the challenge is burned when they are used up */
        maxAttempts: 5,
        /** Open challenges per user; creating one more burns the oldest */
        maxOpenPerUser: 3,
        /** Email codes that can be (re)sent for one challenge after its creation */
        maxResends: 3,
    },
    /** Max number of (organisation, user) entries kept in the device cookie */
    maxDeviceCookieAccounts: 10,
    /** shared with the client, see AuthClientConfig */
    accessToken: AuthClientConfig.accessToken,
    /**
     * Refresh-token rotation and reuse detection (#494). Constraints that keep client and server consistent:
     * - requestTimeoutMs > txTimeoutMs × (1 + txRetries)
     * - graceRetryDelayMs < graceWindowSeconds
     * - keyRetryWindowSeconds ≤ accessToken.age − accessToken.refreshInterval
     * - maxAttemptsPerKey ≥ attempts of retryBackoffMs within keyRetryWindowSeconds (≈ 14)
     */
    refresh: {
        // ----- client (requestTimeoutMs, retryBackoffMs, graceRetryDelayMs), see AuthClientConfig -----
        ...AuthClientConfig.refresh,
        // ----- server -----
        /** a rotated token presented again without its key within this window gets 409 RETRY instead of a reuse decision */
        graceWindowSeconds: 10,
        /** retries with the rotation key are accepted for this long after the rotation; afterwards plain 401 */
        keyRetryWindowSeconds: 10 * 60,
        /** highest accepted X-Refresh-Attempt */
        maxAttemptsPerKey: 20,
        /** timeout of the Serializable rotation transaction */
        txTimeoutMs: 5_000,
        /** retries of the rotation transaction on a serialization failure (P2034) */
        txRetries: 1,
        /**
         * Developer email on confirmed reuse: once per family, and at most this many per hour (rate limiter, consumed when sent).
         * A suppressed email is noted in the CRITICAL audit entry.
         */
        reuseAlertThrottle: { perUserPerHour: 1, totalPerHour: 10 },
    },
    /**
     * Session lifetime, fixed at login and never extended afterwards (#509).
     * - idleDays: sliding window, every new refresh token ends at most this far in the future
     * - absoluteDays: hard limit from the login (Session.absoluteEOL)
     * The idle timeout is not stored on the session: it is derived from Session.mfaUsed, so a change applies to existing sessions at their next refresh.
     */
    session: {
        password: { idleDays: 7, absoluteDays: 30 },
        mfa: { idleDays: 30, absoluteDays: 90 },
        /** Users with role >= admin: absolute maximum capped at this many days */
        adminMaxAbsoluteDays: 30,
        /**
         * A session counts as inactive when it was not used (no refresh) for `cutoffMinutes`.
         * An inactive session is only refreshed if at least `minRemainingMinutes` of its absolute lifetime remain,
         * so a user who opens the app is not logged out a few minutes later in the middle of the work.
         */
        inactive: {
            cutoffMinutes: 30,
            minRemainingMinutes: 120,
        },
    },
    /** Step-up re-authentication before sensitive actions (#824): how long one confirmation is valid */
    stepUp: {
        validMinutes: 15,
    },
};
