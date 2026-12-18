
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
    inactiveRefreshMinAge: 120, // Minimal restlifetime when refreshing an inactive session 
    inactiveCutoff: 30,
    sessionAgesInDays: {
        // In Days
        no2FA: 7,
        email2FA: 14,
        totp2FA: 30,
        newDevice: 3,
        requirePasswordReauth: 30,
        elevatedSessionInMin: {
            password: 10,
            mfa: 20,
        },
    }
};
