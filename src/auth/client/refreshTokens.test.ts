/**
 * Client refresh (#494): Web Lock, in-memory idempotency key with handover, AbortController, retries without give-up.
 */
import { AuthClientConfig } from "@/auth/client/clientConfig";
import {
    __resetRefreshStateForTests,
    announceLoginSuccess,
    AUTH_CHANNEL_NAME,
    AuthChannelMessage,
    getLastSuccess,
    LAST_SUCCESS_STORAGE_KEY,
    REFRESH_LOCK_NAME,
    refreshTokens,
    runWithRefreshStopped,
    setLastSuccess,
} from "./refreshTokens";

type FetchCall = { key: string; attempt: number; init: RequestInit };

const mockFetch = vi.fn();
const fetchCalls = (): FetchCall[] => mockFetch.mock.calls.map((call) => {
    const init = call[1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    return { key: headers["X-Idempotency-Key"], attempt: Number(headers["X-Refresh-Attempt"]), init };
});
const respond = (status: number, body: object = { message: "" }) => new Response(JSON.stringify(body), { status });

/** Another tab: a second channel object of the same name */
let otherTab: BroadcastChannel;
let otherTabMessages: AuthChannelMessage[];
/** BroadcastChannel delivers asynchronously */
const flushChannel = () => new Promise<void>((resolve) => setTimeout(resolve, 20));

/** Web Lock mock: callbacks run one after another, like the real exclusive lock */
let lockTail: Promise<unknown> = Promise.resolve();
/** "released" after each lock callback settled */
let lockEvents: string[] = [];
const lockRequest = vi.fn((_name: string, callback: () => Promise<unknown>) => {
    const run = lockTail.then(() => callback()).finally(() => lockEvents.push("released"));
    lockTail = run.catch(() => undefined);
    return run;
});
const setOnline = (online: boolean) => Object.defineProperty(navigator, "onLine", { value: online, configurable: true });
/** a fetch that only ends when its signal is aborted */
const hangingFetch = (_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
});

describe("refreshTokens", () => {
    beforeEach(() => {
        __resetRefreshStateForTests();
        localStorage.clear();
        sessionStorage.clear();
        mockFetch.mockReset();
        global.fetch = mockFetch;
        lockRequest.mockClear();
        lockTail = Promise.resolve();
        lockEvents = [];
        setOnline(true);
        Object.defineProperty(navigator, "locks", { value: { request: lockRequest }, configurable: true });
        otherTabMessages = [];
        otherTab = new BroadcastChannel(AUTH_CHANNEL_NAME);
        otherTab.onmessage = (event) => otherTabMessages.push(event.data);
    });

    afterEach(() => {
        otherTab.close();
        __resetRefreshStateForTests();
        vi.useRealTimers();
    });

    it("refreshes under the Web Lock with a new key, attempt 1 and an abort signal, without keepalive", async () => {
        mockFetch.mockResolvedValue(respond(200));

        await expect(refreshTokens()).resolves.toBe("refreshed");

        expect(lockRequest).toHaveBeenCalledWith(REFRESH_LOCK_NAME, expect.any(Function));
        const [call] = fetchCalls();
        expect(call.key).toMatch(/^[0-9a-f-]{36}$/);
        expect(call.attempt).toBe(1);
        expect(call.init).toMatchObject({ method: "POST", signal: expect.any(AbortSignal) });
        expect(call.init.keepalive).toBeUndefined();
        expect(mockFetch).toHaveBeenCalledWith("/api/auth/refresh", expect.anything());
    });

    it("sets lastSuccess and broadcasts PENDING_KEY before the attempt and TOKEN_REFRESHED after the 200", async () => {
        mockFetch.mockResolvedValue(respond(200));

        await refreshTokens();
        await flushChannel();

        expect(getLastSuccess()).not.toBeNull();
        expect(otherTabMessages.map(m => m.type)).toEqual(["PENDING_KEY", "TOKEN_REFRESHED"]);
        expect(otherTabMessages[0]).toEqual({ type: "PENDING_KEY", data: { key: fetchCalls()[0].key, attempt: 1 } });
    });

    it("skips without request when lastSuccess is younger than refreshInterval", async () => {
        setLastSuccess(new Date().toISOString());

        await expect(refreshTokens()).resolves.toBe("skipped");
        expect(mockFetch).not.toHaveBeenCalled();
        expect(lockRequest).not.toHaveBeenCalled();
    });

    it("re-checks lastSuccess inside the lock: skips when the owner tab refreshed while this tab waited", async () => {
        lockRequest.mockImplementationOnce((_name, callback) => {
            setLastSuccess(new Date().toISOString()); // the owner tab finished meanwhile
            return callback();
        });

        await expect(refreshTokens()).resolves.toBe("skipped");
        expect(mockFetch).not.toHaveBeenCalled();
    });

    it("refreshes despite a fresh lastSuccess when forced (login page)", async () => {
        setLastSuccess(new Date().toISOString());
        mockFetch.mockResolvedValue(respond(200));

        await expect(refreshTokens({ force: true })).resolves.toBe("refreshed");
    });

    it("queues at most one request per tab: parallel calls share the running refresh", async () => {
        mockFetch.mockResolvedValue(respond(200));

        const [a, b, c] = await Promise.all([refreshTokens(), refreshTokens(), refreshTokens()]);

        expect([a, b, c]).toEqual(["refreshed", "refreshed", "refreshed"]);
        expect(mockFetch).toHaveBeenCalledTimes(1);
        expect(lockRequest).toHaveBeenCalledTimes(1);
    });

    it("on 401 broadcasts LOGOUT, clears lastSuccess and drops the key", async () => {
        setLastSuccess(new Date(Date.now() - 3600_000).toISOString());
        mockFetch.mockResolvedValue(respond(401));

        await expect(refreshTokens()).resolves.toBe("loggedOut");
        await flushChannel();

        expect(otherTabMessages.at(-1)).toEqual({ type: "LOGOUT" });
        expect(localStorage.getItem(LAST_SUCCESS_STORAGE_KEY)).toBeNull();

        mockFetch.mockResolvedValue(respond(200));
        await refreshTokens();
        expect(fetchCalls()[1].key).not.toBe(fetchCalls()[0].key);
        expect(fetchCalls()[1].attempt).toBe(1);
    });

    describe("retries with the same key (no give-up)", () => {
        beforeEach(() => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        });

        it("on 429 / 5xx / network errors: backs off per retryBackoffMs and increments the attempt", async () => {
            mockFetch
                .mockResolvedValueOnce(respond(503))
                .mockResolvedValueOnce(respond(429))
                .mockRejectedValueOnce(new TypeError("network down"))
                .mockResolvedValueOnce(respond(200));
            const { retryBackoffMs } = AuthClientConfig.refresh;

            const result = refreshTokens();
            await vi.advanceTimersByTimeAsync(0);
            expect(mockFetch).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(retryBackoffMs[0]);
            expect(mockFetch).toHaveBeenCalledTimes(2);
            await vi.advanceTimersByTimeAsync(retryBackoffMs[1]);
            expect(mockFetch).toHaveBeenCalledTimes(3);
            await vi.advanceTimersByTimeAsync(retryBackoffMs[2]);

            await expect(result).resolves.toBe("refreshed");
            const calls = fetchCalls();
            expect(new Set(calls.map(c => c.key)).size).toBe(1);
            expect(calls.map(c => c.attempt)).toEqual([1, 2, 3, 4]);
        });

        it("keeps retrying at the last backoff step and never gives up", async () => {
            mockFetch.mockResolvedValue(respond(500));
            const { retryBackoffMs } = AuthClientConfig.refresh;

            void refreshTokens();
            const total = retryBackoffMs.reduce((a, b) => a + b, 0) + 3 * retryBackoffMs.at(-1)!;
            await vi.advanceTimersByTimeAsync(total);

            expect(mockFetch.mock.calls.length).toBe(retryBackoffMs.length + 4);
            expect(new Set(fetchCalls().map(c => c.key)).size).toBe(1);
        });

        it("aborts an attempt after requestTimeoutMs and retries with the same key", async () => {
            mockFetch
                .mockImplementationOnce((_url, init: RequestInit) => new Promise((_resolve, reject) => {
                    init.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
                }))
                .mockResolvedValueOnce(respond(200));

            const result = refreshTokens();
            await vi.advanceTimersByTimeAsync(AuthClientConfig.refresh.requestTimeoutMs);
            expect((fetchCalls()[0].init.signal as AbortSignal).aborted).toBe(true);
            await vi.advanceTimersByTimeAsync(AuthClientConfig.refresh.retryBackoffMs[0]);

            await expect(result).resolves.toBe("refreshed");
            expect(fetchCalls().map(c => c.attempt)).toEqual([1, 2]);
            expect(fetchCalls()[1].key).toBe(fetchCalls()[0].key);
        });

        it("on 409 RETRY waits graceRetryDelayMs and retries with the same key, attempt + 1", async () => {
            mockFetch
                .mockResolvedValueOnce(respond(409, { code: "RETRY" }))
                .mockResolvedValueOnce(respond(200));

            const result = refreshTokens();
            await vi.advanceTimersByTimeAsync(AuthClientConfig.refresh.graceRetryDelayMs - 1);
            expect(mockFetch).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(1);

            await expect(result).resolves.toBe("refreshed");
            expect(fetchCalls().map(c => c.attempt)).toEqual([1, 2]);
        });

        it("on 409 SUPERSEDED continues immediately with attempt + 1", async () => {
            mockFetch
                .mockResolvedValueOnce(respond(409, { code: "SUPERSEDED" }))
                .mockResolvedValueOnce(respond(200));

            await expect(refreshTokens()).resolves.toBe("refreshed");
            expect(fetchCalls().map(c => c.attempt)).toEqual([1, 2]);
        });

        it("keeps the key in memory only: nothing in localStorage or sessionStorage", async () => {
            mockFetch.mockResolvedValueOnce(respond(503)).mockResolvedValueOnce(respond(200));

            const result = refreshTokens();
            await vi.advanceTimersByTimeAsync(0);
            const key = fetchCalls()[0].key;
            const stored = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
            expect(stored).not.toContain(key);
            await vi.advanceTimersByTimeAsync(AuthClientConfig.refresh.retryBackoffMs[0]);
            await result;
        });
    });

    describe("offline", () => {
        beforeEach(() => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        });

        it("waits for the online event instead of backing off, then continues with the same key, attempt + 1", async () => {
            setOnline(false);
            mockFetch
                .mockRejectedValueOnce(new TypeError("network down"))
                .mockResolvedValueOnce(respond(200));

            const result = refreshTokens();
            await vi.advanceTimersByTimeAsync(AuthClientConfig.refresh.retryBackoffMs.at(-1)! * 3);
            expect(mockFetch).toHaveBeenCalledTimes(1);

            setOnline(true);
            window.dispatchEvent(new Event("online"));
            await vi.advanceTimersByTimeAsync(0);

            await expect(result).resolves.toBe("refreshed");
            expect(fetchCalls().map(c => c.attempt)).toEqual([1, 2]);
            expect(fetchCalls()[1].key).toBe(fetchCalls()[0].key);
        });

        it("uses the normal backoff while navigator.onLine is true", async () => {
            mockFetch.mockRejectedValueOnce(new TypeError("network down")).mockResolvedValueOnce(respond(200));

            const result = refreshTokens();
            await vi.advanceTimersByTimeAsync(AuthClientConfig.refresh.retryBackoffMs[0] - 1);
            expect(mockFetch).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(1);

            await expect(result).resolves.toBe("refreshed");
        });
    });

    describe("logout: stop flag and refresh lock", () => {
        beforeEach(() => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        });

        it("ends a running owner loop at once (backoff wait aborted), then runs the logout inside the lock", async () => {
            mockFetch.mockResolvedValue(respond(503));
            const refresh = refreshTokens();
            await vi.advanceTimersByTimeAsync(0);

            const logout = runWithRefreshStopped(async () => { lockEvents.push("logout"); });
            await vi.advanceTimersByTimeAsync(0);

            await expect(refresh).resolves.toBe("stopped");
            await logout;
            // the refresh released the lock before the logout ran in it
            expect(lockEvents).toEqual(["released", "logout", "released"]);
            expect(mockFetch).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(20); // BroadcastChannel delivery
            expect(otherTabMessages).toContainEqual({ type: "STOP_REFRESH" });
        });

        it("aborts a running request", async () => {
            mockFetch.mockImplementation(hangingFetch);
            const refresh = refreshTokens();
            await vi.advanceTimersByTimeAsync(0);

            await runWithRefreshStopped(async () => undefined);

            await expect(refresh).resolves.toBe("stopped");
            expect((fetchCalls()[0].init.signal as AbortSignal).aborted).toBe(true);
        });

        it("starts no new refresh after the logout until a login resumes it", async () => {
            mockFetch.mockResolvedValue(respond(200));
            await runWithRefreshStopped(async () => undefined);

            await expect(refreshTokens({ force: true })).resolves.toBe("stopped");
            expect(mockFetch).not.toHaveBeenCalled();

            announceLoginSuccess("/de/app/cadet");
            await expect(refreshTokens({ force: true })).resolves.toBe("refreshed");
        });

        it("stops on STOP_REFRESH from another tab", async () => {
            mockFetch.mockImplementation(hangingFetch);
            const refresh = refreshTokens();
            await vi.advanceTimersByTimeAsync(0);

            otherTab.postMessage({ type: "STOP_REFRESH" });
            await vi.advanceTimersByTimeAsync(20);

            await expect(refresh).resolves.toBe("stopped");
        });

        it("resumes the refresh in every tab when the logout fails", async () => {
            mockFetch.mockResolvedValue(respond(200));

            await expect(runWithRefreshStopped(async () => { throw new Error("logout failed"); })).rejects.toThrow("logout failed");

            await vi.advanceTimersByTimeAsync(20);
            expect(otherTabMessages).toContainEqual({ type: "RESUME_REFRESH" });
            await expect(refreshTokens({ force: true })).resolves.toBe("refreshed");
        });
    });

    describe("handover between tabs", () => {
        it("continues a pending key of the previous owner with the announced attempt + 1", async () => {
            // the channel of this tab is opened by the first call (skipped), then the handover is delivered
            setLastSuccess(new Date().toISOString());
            await refreshTokens();
            otherTab.postMessage({ type: "PENDING_KEY", data: { key: "11111111-2222-4333-8444-555555555555", attempt: 2 } });
            await flushChannel();
            setLastSuccess(null);
            mockFetch.mockResolvedValue(respond(200));

            await refreshTokens();

            expect(fetchCalls()[0]).toMatchObject({ key: "11111111-2222-4333-8444-555555555555", attempt: 3 });
        });

        it.each(["TOKEN_REFRESHED", "LOGOUT"] as const)("drops a handed-over key on %s", async (type) => {
            setLastSuccess(new Date().toISOString());
            await refreshTokens();
            otherTab.postMessage({ type: "PENDING_KEY", data: { key: "11111111-2222-4333-8444-555555555555", attempt: 2 } });
            otherTab.postMessage(type === "LOGOUT" ? { type } : { type, data: { lastSuccess: new Date(0).toISOString() } });
            await flushChannel();
            setLastSuccess(null);
            mockFetch.mockResolvedValue(respond(200));

            await refreshTokens();

            expect(fetchCalls()[0].key).not.toBe("11111111-2222-4333-8444-555555555555");
            expect(fetchCalls()[0].attempt).toBe(1);
        });
    });
});
