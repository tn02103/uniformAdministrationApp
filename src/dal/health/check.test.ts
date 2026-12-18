import { prismaMock } from '@test-utils/prisma-mock';
import { __unsecuredCheckDatabase, DATABASE_CHECK_TIMEOUT_MS } from "./check";

describe("__unsecuredCheckDatabase", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("resolves if the database answers", async () => {
        prismaMock.$queryRaw.mockResolvedValue([{ "?column?": 1 }]);

        await expect(__unsecuredCheckDatabase()).resolves.toBeUndefined();
        expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(1);
    });

    it("rejects if the query fails", async () => {
        prismaMock.$queryRaw.mockRejectedValue(new Error("connection refused"));

        await expect(__unsecuredCheckDatabase()).rejects.toThrow("connection refused");
    });

    it("rejects if the database does not answer in time", async () => {
        vi.useFakeTimers();
        prismaMock.$queryRaw.mockReturnValue(new Promise(() => { }) as never);

        const result = __unsecuredCheckDatabase();
        const assertion = expect(result).rejects.toThrow(`did not answer within ${DATABASE_CHECK_TIMEOUT_MS} ms`);
        await vi.advanceTimersByTimeAsync(DATABASE_CHECK_TIMEOUT_MS);
        await assertion;
    });
});
