import { AuthClientConfig } from "./clientConfig";

/**
 * Client side of the refresh-token rotation (#494): one shared `refreshTokens()` for every trigger
 * (interval tick, visibilitychange / pageshow / online, login page).
 *
 * - Web Locks (`navigator.locks`, lock "uniform-refresh") make sure only one tab refreshes at a time.
 *   At most one request per tab is queued for the lock.
 * - `lastSuccess` (localStorage, shared by all tabs) is checked before taking the lock and again inside it:
 *   a tab that waited for the lock skips if the owner tab refreshed meanwhile.
 * - The idempotency key lives in JS memory only, never in localStorage / sessionStorage / IndexedDB:
 *   an infostealer that copies the browser profile must not get it. The owner tab broadcasts
 *   PENDING_KEY {key, attempt} before every attempt and on pagehide; a tab that takes over the lock while
 *   a key is pending continues with the same key and attempt + 1.
 * - Every attempt sends X-Idempotency-Key and X-Refresh-Attempt and is aborted after `requestTimeoutMs`.
 * - No give-up: the key is only dropped on 200 or 401. While the browser is offline the loop waits for the
 *   `online` event instead of backing off.
 * - Logout (`runWithRefreshStopped`) broadcasts STOP_REFRESH: every tab aborts its running attempt / wait, no new
 *   refresh starts, and the logout itself runs inside the lock.
 */

export const REFRESH_LOCK_NAME = "uniform-refresh";
export const AUTH_CHANNEL_NAME = "uniform-auth-sync";
export const LAST_SUCCESS_STORAGE_KEY = "uniform-auth-last-refresh";

export type RefreshOutcome =
    /** a new access token was issued */
    | "refreshed"
    /** lastSuccess was fresh: another tab refreshed */
    | "skipped"
    /** 401: the session ended, LOGOUT was broadcast */
    | "loggedOut"
    /** a logout is running or done (stop flag): nothing was refreshed */
    | "stopped";

export type AuthChannelMessage =
    | { type: "PENDING_KEY"; data: PendingKey }
    | { type: "TOKEN_REFRESHED"; data: { lastSuccess: string } }
    | { type: "LOGOUT" }
    | { type: "STOP_REFRESH" }
    | { type: "RESUME_REFRESH" }
    | { type: "LOGIN_SUCCESS"; data: { lastSuccess: string; redirectUrl: string } };

type PendingKey = { key: string; attempt: number };

type RefreshTokensOptions = {
    /** refresh even if lastSuccess is fresh (login page: the access token of this browser is missing) */
    force?: boolean;
};

// ##### TAB STATE (memory only) #####
/** last PENDING_KEY announced by the owner tab (another tab) */
let handedOverKey: PendingKey | null = null;
/** key and attempt of the refresh this tab is running */
let ownPendingKey: PendingKey | null = null;
let queuedRefresh: Promise<RefreshOutcome> | null = null;
let channel: BroadcastChannel | null = null;
/** stop flag: set by a logout in any tab, cleared by a login or a failed logout */
let stopped = false;
/** aborted by the stop flag: ends the running attempt and wait of this tab's owner loop at once */
let runAbort: AbortController | null = null;

const stopLocally = () => {
    stopped = true;
    runAbort?.abort();
}
const resumeLocally = () => {
    stopped = false;
}

const ensureChannel = (): BroadcastChannel | null => {
    if (channel || typeof window === "undefined" || !("BroadcastChannel" in window)) {
        return channel;
    }
    channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
    channel.addEventListener("message", (event: MessageEvent<AuthChannelMessage>) => {
        switch (event.data?.type) {
            case "PENDING_KEY":
                handedOverKey = event.data.data;
                break;
            case "TOKEN_REFRESHED":
            case "LOGOUT":
                handedOverKey = null;
                break;
            case "LOGIN_SUCCESS":
            case "RESUME_REFRESH":
                handedOverKey = null;
                resumeLocally();
                break;
            case "STOP_REFRESH":
                handedOverKey = null;
                stopLocally();
                break;
        }
    });
    // best effort: a tab that is closed while it owns a pending key hands it over once more
    window.addEventListener("pagehide", () => {
        if (ownPendingKey) {
            channel?.postMessage({ type: "PENDING_KEY", data: ownPendingKey } satisfies AuthChannelMessage);
        }
    });
    return channel;
}

const broadcast = (message: AuthChannelMessage) => ensureChannel()?.postMessage(message);

// ##### LAST SUCCESS (shared by all tabs) #####
export const getLastSuccess = (): string | null => {
    try {
        return localStorage.getItem(LAST_SUCCESS_STORAGE_KEY);
    } catch {
        return null;
    }
}

export const setLastSuccess = (value: string | null) => {
    try {
        if (value) localStorage.setItem(LAST_SUCCESS_STORAGE_KEY, value);
        else localStorage.removeItem(LAST_SUCCESS_STORAGE_KEY);
    } catch {
        // storage unavailable (private mode): every tab refreshes on its own schedule
    }
}

/** true if the last successful refresh of any tab is older than `accessToken.refreshInterval` */
export const isRefreshDue = (): boolean => {
    const lastSuccess = getLastSuccess();
    if (!lastSuccess) return true;
    const age = Date.now() - new Date(lastSuccess).getTime();
    return !(age >= 0 && age < AuthClientConfig.accessToken.refreshInterval * 1000);
}

/** Announces a login of this tab to the other tabs and marks the access token as fresh. */
export const announceLoginSuccess = (redirectUrl: string) => {
    const lastSuccess = new Date().toISOString();
    setLastSuccess(lastSuccess);
    handedOverKey = null;
    resumeLocally();
    broadcast({ type: "LOGIN_SUCCESS", data: { lastSuccess, redirectUrl } });
}

/** Announces a logout of this tab to the other tabs. */
export const announceLogout = () => {
    setLastSuccess(null);
    handedOverKey = null;
    broadcast({ type: "LOGOUT" });
}

/**
 * Runs the logout (`callback`) with the refresh stopped in every tab (#494):
 * 1. broadcast STOP_REFRESH: every tab sets its stop flag and aborts its running attempt / backoff wait at once
 *    (the result does not matter, the logout revokes the tokens), no new refresh starts
 * 2. take the refresh lock: the logout runs after a refresh that was still running, so its 200 cannot set the cookies
 *    again or broadcast TOKEN_REFRESHED after LOGOUT
 * If the callback fails, the refresh is resumed in every tab and the error is passed on.
 */
export const runWithRefreshStopped = async <T>(callback: () => Promise<T>): Promise<T> => {
    ensureChannel();
    stopLocally();
    broadcast({ type: "STOP_REFRESH" });
    try {
        return await withRefreshLock(callback);
    } catch (error) {
        resumeLocally();
        broadcast({ type: "RESUME_REFRESH" });
        throw error;
    }
}

/** Subscribes to the auth messages of the other tabs (and of the refresh in this tab). Returns the unsubscribe function. */
export const subscribeAuthChannel = (listener: (message: AuthChannelMessage) => void): (() => void) => {
    if (typeof window === "undefined" || !("BroadcastChannel" in window)) {
        return () => { };
    }
    // a separate channel object: BroadcastChannel delivers to every other object of the same name, also in this tab
    const subscription = new BroadcastChannel(AUTH_CHANNEL_NAME);
    subscription.onmessage = (event: MessageEvent<AuthChannelMessage>) => listener(event.data);
    ensureChannel();
    return () => subscription.close();
}

// ##### REFRESH #####
/**
 * Refreshes the access token if it is due. Safe to call from every trigger at any time:
 * a call while this tab already waits for or holds the lock returns the same promise.
 */
export const refreshTokens = (options: RefreshTokensOptions = {}): Promise<RefreshOutcome> => {
    ensureChannel();
    if (queuedRefresh) {
        return queuedRefresh;
    }
    if (stopped) {
        return Promise.resolve("stopped");
    }
    if (!options.force && !isRefreshDue()) {
        return Promise.resolve("skipped");
    }
    queuedRefresh = withRefreshLock(async () => {
        // re-check inside the lock: the owner tab may have refreshed while this tab waited
        if (!options.force && !isRefreshDue()) {
            return "skipped" as const;
        }
        return runRefresh();
    }).finally(() => {
        queuedRefresh = null;
    });
    return queuedRefresh;
}

const withRefreshLock = <T>(callback: () => Promise<T>): Promise<T> => {
    if (typeof navigator !== "undefined" && navigator.locks?.request) {
        return navigator.locks.request(REFRESH_LOCK_NAME, callback);
    }
    // no Web Locks (very old browser): only this tab is serialised
    return callback();
}

/** The owner loop: one key, attempts until 200 or 401, or until a logout stops it. */
const runRefresh = async (): Promise<RefreshOutcome> => {
    const { graceRetryDelayMs, retryBackoffMs } = AuthClientConfig.refresh;
    // a tab that gets the lock while a key is pending takes it over: the previous owner is finished or gone
    let pending: PendingKey = handedOverKey
        ? { key: handedOverKey.key, attempt: handedOverKey.attempt + 1 }
        : { key: crypto.randomUUID(), attempt: 1 };
    handedOverKey = null;
    let backoffStep = 0;
    const abort = new AbortController();
    runAbort = abort;

    try {
        while (true) {
            // checked before every attempt: a logout drops the key, the lock is released and the logout continues
            if (stopped) {
                return "stopped";
            }
            ownPendingKey = pending;
            broadcast({ type: "PENDING_KEY", data: pending });

            const result = await sendRefreshRequest(pending, abort.signal);
            if (result.status === 200) {
                const lastSuccess = new Date().toISOString();
                setLastSuccess(lastSuccess);
                broadcast({ type: "TOKEN_REFRESHED", data: { lastSuccess } });
                return "refreshed";
            }
            if (result.status === 401) {
                announceLogout();
                return "loggedOut";
            }
            if (result.status === 409 && result.code === "RETRY") {
                // the cookie jar already holds the newer token of the parallel refresh
                await sleep(graceRetryDelayMs, abort.signal);
            } else if (result.status === 409 && result.code === "SUPERSEDED") {
                // a later attempt with this key already won (handover race): continue with the next attempt
            } else if (isOffline()) {
                // no request can reach the server: wait for the network instead of using up backoff steps and attempts
                await waitForOnline(abort.signal);
            } else {
                // 429 / 5xx / network / timeout: keep the key
                await sleep(retryBackoffMs[Math.min(backoffStep, retryBackoffMs.length - 1)], abort.signal);
                backoffStep++;
            }
            pending = { key: pending.key, attempt: pending.attempt + 1 };
        }
    } finally {
        ownPendingKey = null;
        if (runAbort === abort) runAbort = null;
    }
}

type RefreshRequestResult = { status: number; code?: string };

/**
 * One attempt. Aborted after `requestTimeoutMs`: a Set-Cookie that arrives after the abort is discarded,
 * one that arrived before is sent by the next attempt itself.
 * No `keepalive`: Chromium and Firefox still store the Set-Cookie of an aborted keepalive request, so the late cookie
 * of a slow attempt could overwrite the token of the next one (verified in tests/e2e/auth/refreshTokenRotation.spec.ts).
 */
const sendRefreshRequest = async ({ key, attempt }: PendingKey, stopSignal: AbortSignal): Promise<RefreshRequestResult> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), AuthClientConfig.refresh.requestTimeoutMs);
    // a logout aborts the running attempt as well (no AbortSignal.any: not available in older Safari / Firefox)
    const abortOnStop = () => controller.abort();
    stopSignal.addEventListener("abort", abortOnStop, { once: true });
    if (stopSignal.aborted) controller.abort();
    try {
        const response = await fetch("/api/auth/refresh", {
            method: "POST",
            headers: {
                "X-Idempotency-Key": key,
                "X-Refresh-Attempt": String(attempt),
            },
            signal: controller.signal,
        });
        const code = response.status === 409
            ? await response.json().then((body: { code?: string }) => body?.code).catch(() => undefined)
            : undefined;
        return { status: response.status, code };
    } catch {
        return { status: 0 };
    } finally {
        clearTimeout(timeout);
        stopSignal.removeEventListener("abort", abortOnStop);
    }
}

/** Resolves after `ms`, or at once when `signal` is aborted (logout) */
const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
});

/** Only `onLine === false` is reliable: true does not guarantee a working connection, then the normal backoff applies */
const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

/** Resolves on the `online` event, or at once when `signal` is aborted (logout) */
const waitForOnline = (signal: AbortSignal) => new Promise<void>((resolve) => {
    if (signal.aborted || !isOffline()) return resolve();
    const done = () => {
        window.removeEventListener("online", done);
        signal.removeEventListener("abort", done);
        resolve();
    };
    window.addEventListener("online", done);
    signal.addEventListener("abort", done, { once: true });
});

/** Test only: resets the in-memory state of this tab. */
export const __resetRefreshStateForTests = () => {
    handedOverKey = null;
    ownPendingKey = null;
    queuedRefresh = null;
    stopped = false;
    runAbort = null;
    channel?.close();
    channel = null;
}
