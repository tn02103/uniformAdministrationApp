/*
 * Redis connection management (src/dal/auth/redis.ts), tested against a fake ioredis client:
 * configuration from env vars, retry strategy and graceful degradation.
 */

const { clients, FakeRedis, connectBehaviour } = vi.hoisted(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { EventEmitter } = require("events");
    const connectBehaviour = { fail: false };
    const clients: InstanceType<typeof FakeRedis>[] = [];
    class FakeRedis extends EventEmitter {
        status = "wait";
        options: Record<string, unknown>;
        connect = vi.fn(() => connectBehaviour.fail ? Promise.reject(new Error("ECONNREFUSED")) : Promise.resolve());
        constructor(options: Record<string, unknown>) {
            super();
            this.options = options;
            clients.push(this);
        }
    }
    return { clients, FakeRedis, connectBehaviour };
});

vi.mock("ioredis", () => ({ default: FakeRedis }));

const loadModule = async () => {
    vi.resetModules();
    return import("./redis");
};

describe("redis", () => {
    let errorSpy: ReturnType<typeof vi.spyOn>;
    let warnSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        clients.length = 0;
        connectBehaviour.fail = false;
        errorSpy = vi.spyOn(console, "error").mockImplementation(() => { });
        warnSpy = vi.spyOn(console, "warn").mockImplementation(() => { });
        vi.spyOn(console, "info").mockImplementation(() => { });
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    describe("configuration", () => {
        it("creates no client when REDIS_ENABLED is not true", async () => {
            vi.stubEnv("REDIS_ENABLED", "false");
            const { redis, isRedisAvailable } = await loadModule();
            expect(redis).toBeNull();
            expect(clients).toHaveLength(0);
            expect(isRedisAvailable()).toBe(false);
        });

        it("logs an error and creates no client when REDIS_HOST is missing", async () => {
            vi.stubEnv("REDIS_ENABLED", "true");
            vi.stubEnv("REDIS_HOST", "");
            const { redis, isRedisAvailable } = await loadModule();
            expect(redis).toBeNull();
            expect(isRedisAvailable()).toBe(false);
            expect(errorSpy).toHaveBeenCalledWith("Redis: REDIS_ENABLED is true but REDIS_HOST is not set");
        });

        it("passes host, port and password from env vars and connects", async () => {
            vi.stubEnv("REDIS_ENABLED", "true");
            vi.stubEnv("REDIS_HOST", "redis.svc");
            vi.stubEnv("REDIS_PORT", "6380");
            vi.stubEnv("REDIS_PASSWORD", "secret");
            await loadModule();
            expect(clients).toHaveLength(1);
            expect(clients[0].options).toMatchObject({ host: "redis.svc", port: 6380, password: "secret" });
            expect(clients[0].connect).toHaveBeenCalledTimes(1);
        });

        it("uses port 6379 and no password by default", async () => {
            vi.stubEnv("REDIS_ENABLED", "true");
            vi.stubEnv("REDIS_HOST", "redis.svc");
            vi.stubEnv("REDIS_PORT", "");
            vi.stubEnv("REDIS_PASSWORD", "");
            await loadModule();
            expect(clients[0].options).toMatchObject({ port: 6379, password: undefined });
        });

        it("fails fast while disconnected instead of queueing commands", async () => {
            vi.stubEnv("REDIS_ENABLED", "true");
            vi.stubEnv("REDIS_HOST", "redis.svc");
            await loadModule();
            expect(clients[0].options).toMatchObject({ enableOfflineQueue: false, lazyConnect: true });
        });
    });

    describe("retry strategy", () => {
        it("backs off linearly and caps the delay", async () => {
            const { redisRetryStrategy, REDIS_MAX_RETRY_DELAY_MS } = await loadModule();
            expect(redisRetryStrategy(1)).toBe(200);
            expect(redisRetryStrategy(5)).toBe(1000);
            expect(redisRetryStrategy(1000)).toBe(REDIS_MAX_RETRY_DELAY_MS);
        });

        it("never gives up, so the app reconnects after a Redis restart", async () => {
            const { redisRetryStrategy } = await loadModule();
            for (const times of [1, 3, 4, 50, 10_000]) {
                expect(redisRetryStrategy(times)).toEqual(expect.any(Number));
            }
        });

        it("is the strategy passed to the client", async () => {
            vi.stubEnv("REDIS_ENABLED", "true");
            vi.stubEnv("REDIS_HOST", "redis.svc");
            const { redisRetryStrategy } = await loadModule();
            expect(clients[0].options.retryStrategy).toBe(redisRetryStrategy);
        });
    });

    describe("graceful degradation", () => {
        beforeEach(() => {
            vi.stubEnv("REDIS_ENABLED", "true");
            vi.stubEnv("REDIS_HOST", "redis.svc");
        });

        it("is available only while the client is ready", async () => {
            const { isRedisAvailable } = await loadModule();
            expect(isRedisAvailable()).toBe(false);
            clients[0].status = "ready";
            expect(isRedisAvailable()).toBe(true);
            clients[0].status = "reconnecting";
            expect(isRedisAvailable()).toBe(false);
        });

        it("does not throw when the initial connection fails", async () => {
            connectBehaviour.fail = true;
            const { redis, isRedisAvailable } = await loadModule();
            await vi.waitFor(() => expect(errorSpy).toHaveBeenCalledWith("Redis: Failed to establish initial connection:", "ECONNREFUSED"));
            expect(redis).not.toBeNull();
            expect(isRedisAvailable()).toBe(false);
        });

        it("logs the disconnect once and suppresses errors of reconnect attempts", async () => {
            await loadModule();
            const client = clients[0];

            // errors before the first successful connection are not logged per attempt
            client.emit("error", new Error("ECONNREFUSED"));
            expect(errorSpy).not.toHaveBeenCalled();

            client.emit("ready");
            client.emit("error", new Error("ECONNRESET"));
            expect(errorSpy).toHaveBeenCalledWith("Redis connection error:", "ECONNRESET");

            client.emit("close");
            client.emit("close");
            expect(warnSpy).toHaveBeenCalledTimes(1);

            errorSpy.mockClear();
            client.emit("error", new Error("ECONNREFUSED"));
            expect(errorSpy).not.toHaveBeenCalled();
        });
    });
});
