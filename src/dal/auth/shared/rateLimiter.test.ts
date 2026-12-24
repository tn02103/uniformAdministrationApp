import { RateLimiterRes } from "rate-limiter-flexible";

/*
 * Rate limiter abstraction: Redis backend, memory fallback and key scoping.
 * Redis is an ioredis-mock instance that survives vi.resetModules, so a re-imported module
 * behaves like a second app instance that shares the same Redis.
 */

const { redisMock, redisState } = vi.hoisted(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const IORedisMock = require("ioredis-mock");
    return {
        redisMock: new IORedisMock(),
        redisState: { available: true },
    };
});

vi.mock("./redis", () => ({
    redis: redisMock,
    isRedisAvailable: () => redisState.available,
}));

type RateLimiterModule = typeof import("./rateLimiter");

/** Fresh module = fresh memory counters and fallback state, like a new app instance. */
const loadModule = async (): Promise<RateLimiterModule> => {
    vi.resetModules();
    return import("./rateLimiter");
};

const options = { keyPrefix: "test_limiter", points: 3, duration: 60 };

describe("rateLimiter", () => {
    let warnSpy: ReturnType<typeof vi.spyOn>;
    let infoSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(async () => {
        await redisMock.flushall();
        redisState.available = true;
        vi.stubEnv("REDIS_ENABLED", "true");
        warnSpy = vi.spyOn(console, "warn").mockImplementation(() => { });
        infoSpy = vi.spyOn(console, "info").mockImplementation(() => { });
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    describe("Redis backend", () => {
        it("stores counters in Redis under rl:<keyPrefix>:<key>", async () => {
            const { createRateLimiter } = await loadModule();
            const limiter = createRateLimiter(options);

            const res = await limiter.consume("user-1", 2);

            expect(res.consumedPoints).toBe(2);
            expect(res.remainingPoints).toBe(1);
            expect(await redisMock.get("rl:test_limiter:user-1")).toBe("2");
            expect(warnSpy).not.toHaveBeenCalled();
        });

        it("shares counters between app instances", async () => {
            const instanceA = (await loadModule()).createRateLimiter(options);
            await instanceA.consume("user-1", 2);

            const instanceB = (await loadModule()).createRateLimiter(options);
            const state = await instanceB.get("user-1");

            expect(state?.consumedPoints).toBe(2);
            await expect(instanceB.consume("user-1", 2)).rejects.toBeInstanceOf(RateLimiterRes);
        });

        it("rejects with RateLimiterRes once the limit is exceeded", async () => {
            const { createRateLimiter } = await loadModule();
            const limiter = createRateLimiter(options);
            await limiter.consume("user-1", 3);

            const error = await limiter.consume("user-1").catch((e) => e);

            expect(error).toBeInstanceOf(RateLimiterRes);
            expect(error.consumedPoints).toBe(4);
            expect(error.remainingPoints).toBe(0);
            expect(error.msBeforeNext).toBeGreaterThan(0);
        });

        it("get returns null for unknown keys and delete removes the counter", async () => {
            const { createRateLimiter } = await loadModule();
            const limiter = createRateLimiter(options);

            expect(await limiter.get("user-1")).toBeNull();
            await limiter.consume("user-1");
            expect(await limiter.delete("user-1")).toBe(true);
            expect(await limiter.get("user-1")).toBeNull();
            expect(await redisMock.exists("rl:test_limiter:user-1")).toBe(0);
        });
    });

    describe("memory fallback", () => {
        it("uses memory without warning when Redis is disabled", async () => {
            vi.stubEnv("REDIS_ENABLED", "false");
            const { createRateLimiter } = await loadModule();
            const limiter = createRateLimiter(options);

            await limiter.consume("user-1", 3);
            await expect(limiter.consume("user-1")).rejects.toBeInstanceOf(RateLimiterRes);

            expect(await redisMock.keys("*")).toEqual([]);
            expect(warnSpy).not.toHaveBeenCalled();
        });

        it("falls back to memory and warns once when Redis is not connected", async () => {
            redisState.available = false;
            const { createRateLimiter } = await loadModule();
            const limiter = createRateLimiter(options);

            await limiter.consume("user-1");
            await limiter.consume("user-1");
            await limiter.consume("user-1");
            await expect(limiter.consume("user-1")).rejects.toBeInstanceOf(RateLimiterRes);

            expect(await redisMock.keys("*")).toEqual([]);
            expect(warnSpy).toHaveBeenCalledTimes(1);
            expect(warnSpy.mock.calls[0][0]).toContain("Falling back to in-memory rate limiting");
        });

        it("falls back to memory without throwing when a Redis command fails", async () => {
            const { createRateLimiter } = await loadModule();
            const limiter = createRateLimiter(options);
            await limiter.consume("user-1"); // creates the Redis limiter and its rlflxIncr command

            const failure = vi.spyOn(redisMock, "rlflxIncr").mockRejectedValue(new Error("Connection is closed."));

            const res = await limiter.consume("user-1");

            expect(res.consumedPoints).toBe(1); // counted in memory, Redis still holds 1
            expect(await redisMock.get("rl:test_limiter:user-1")).toBe("1");
            expect(warnSpy).toHaveBeenCalledTimes(1);
            expect(warnSpy.mock.calls[0][0]).toContain("Redis command failed");

            failure.mockRestore();
            await limiter.consume("user-1");
            expect(await redisMock.get("rl:test_limiter:user-1")).toBe("2");
            expect(infoSpy).toHaveBeenCalledWith(expect.stringContaining("Redis is available again"));
        });

        it("logs the fallback again after Redis was back in between", async () => {
            const { createRateLimiter } = await loadModule();
            const limiter = createRateLimiter(options);

            redisState.available = false;
            await limiter.consume("user-1");
            redisState.available = true;
            await limiter.consume("user-1");
            redisState.available = false;
            await limiter.consume("user-1");

            expect(warnSpy).toHaveBeenCalledTimes(2);
        });
    });

    describe("key scoping", () => {
        it("keeps keys of different limiters apart", async () => {
            const { createRateLimiter } = await loadModule();
            const a = createRateLimiter({ ...options, keyPrefix: "limiter_a" });
            const b = createRateLimiter({ ...options, keyPrefix: "limiter_b" });

            await a.consume("same-key", 3);

            expect((await b.consume("same-key")).consumedPoints).toBe(1);
            expect(await redisMock.get("rl:limiter_a:same-key")).toBe("3");
            expect(await redisMock.get("rl:limiter_b:same-key")).toBe("1");
        });

        it("scopedKey combines organisationId and the hashed, normalised identifier", async () => {
            const { scopedKey } = await loadModule();
            const key = scopedKey("org-1", " Test@Example.com ");
            expect(key).toMatch(/^org-1:[0-9a-f]{64}$/);
            expect(key).not.toContain("example");
            expect(scopedKey("org-1", "test@example.com")).toBe(key);
            expect(scopedKey("org-1", "a@b.de")).not.toBe(scopedKey("org-2", "a@b.de"));
        });

        it("keeps the same identifier of two organisations apart", async () => {
            const { createRateLimiter, scopedKey } = await loadModule();
            const limiter = createRateLimiter(options);

            await limiter.consume(scopedKey("org-1", "a@b.de"), 3);

            await expect(limiter.consume(scopedKey("org-2", "a@b.de"))).resolves.toBeInstanceOf(RateLimiterRes);
            await expect(limiter.consume(scopedKey("org-1", "a@b.de"))).rejects.toBeInstanceOf(RateLimiterRes);
        });

        it("warns when a keyPrefix is used twice", async () => {
            const { createRateLimiter } = await loadModule();
            createRateLimiter(options);
            createRateLimiter(options);
            expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('keyPrefix "test_limiter" is used more than once'));
        });
    });
});
