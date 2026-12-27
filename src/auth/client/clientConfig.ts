/**
 * Auth settings the browser needs (access token refresh, #494). Holds no secrets and reads no environment variables,
 * so client code imports it instead of the server-side `AuthConfig`, which includes these values.
 */
export const AuthClientConfig = {
    accessToken: {
        /** lifetime of the access token (iron-session) in seconds */
        age: 15 * 60,
        /** a refresh is due once the last successful refresh of any tab is older than this (seconds) */
        refreshInterval: 5 * 60,
        /** how often a tab checks whether a refresh is due (seconds) */
        keepAliveCheckInterval: 60,
    },
    refresh: {
        /** AbortController timeout of one refresh attempt */
        requestTimeoutMs: 15_000,
        /** pause before the next attempt with the same key; the last value repeats */
        retryBackoffMs: [1_000, 2_000, 5_000, 10_000, 30_000, 60_000],
        /** pause after a 409 RETRY */
        graceRetryDelayMs: 1_000,
    },
};
