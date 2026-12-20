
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
    accessToken: {
        age: 15 * 60,
        refreshInterval: 5 * 60,
        keepAliveCheckInterval: 60,
    },
    refreshTokenReuse: {
        acceptedTime: 1000,
        mediumRiskTime: 5000,
    },
    accessTokenAgeMinutes: 15,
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
};
