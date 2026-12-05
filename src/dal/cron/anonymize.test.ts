import { __unsecuredRunScheduledAnonymization } from "@/dal/cadet/anonymization/scheduledAnonymization";
import { handleAnonymizeCronRequest } from "./anonymize";
import { authorizeCronRequest, CRON_SECRET_MIN_LENGTH } from "./authorization";

vi.mock("@/dal/cadet/anonymization/scheduledAnonymization", () => ({
    __unsecuredRunScheduledAnonymization: vi.fn(),
}));

const secret = "a".repeat(CRON_SECRET_MIN_LENGTH);
const okResult = { organisations: 2, anonymized: 3, failedCadets: 0, failedOrganisations: 0 };

const request = (authorization?: string) =>
    new Request("http://localhost/api/cron/anonymize", {
        method: "POST",
        headers: authorization ? { authorization } : {},
    });

describe("authorizeCronRequest", () => {
    it("authorizes the correct bearer secret", () => {
        expect(authorizeCronRequest(`Bearer ${secret}`, secret)).toBe("authorized");
    });

    it.each([
        ["no header", null],
        ["an empty header", ""],
        ["a wrong secret", `Bearer ${"b".repeat(CRON_SECRET_MIN_LENGTH)}`],
        ["a prefix of the secret", `Bearer ${secret.slice(0, -1)}`],
        ["the secret without Bearer", secret],
        ["another scheme", `Basic ${secret}`],
        ["an empty bearer", "Bearer "],
    ])("rejects %s", (_, header) => {
        expect(authorizeCronRequest(header, secret)).toBe("unauthorized");
    });

    it.each([
        ["missing", undefined],
        ["empty", ""],
        ["too short", "a".repeat(CRON_SECRET_MIN_LENGTH - 1)],
    ])("is not configured when CRON_SECRET is %s, even if the header matches", (_, configured) => {
        expect(authorizeCronRequest(`Bearer ${configured ?? ""}`, configured)).toBe("not-configured");
    });
});

describe("handleAnonymizeCronRequest", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubEnv("CRON_SECRET", secret);
        vi.mocked(__unsecuredRunScheduledAnonymization).mockResolvedValue(okResult);
        vi.spyOn(console, "info").mockImplementation(() => { });
        vi.spyOn(console, "error").mockImplementation(() => { });
    });
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("runs the job and returns its counts", async () => {
        const response = await handleAnonymizeCronRequest(request(`Bearer ${secret}`));

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ status: "ok", ...okResult });
        expect(response.headers.get("Cache-Control")).toBe("no-store");
        expect(__unsecuredRunScheduledAnonymization).toHaveBeenCalledTimes(1);
    });

    it("returns 401 and does not run the job with a wrong secret", async () => {
        const response = await handleAnonymizeCronRequest(request("Bearer wrong"));

        expect(response.status).toBe(401);
        expect(__unsecuredRunScheduledAnonymization).not.toHaveBeenCalled();
    });

    it("returns 401 and does not run the job without a header", async () => {
        const response = await handleAnonymizeCronRequest(request());

        expect(response.status).toBe(401);
        expect(__unsecuredRunScheduledAnonymization).not.toHaveBeenCalled();
    });

    it("returns 503 and does not run the job when CRON_SECRET is not set", async () => {
        vi.stubEnv("CRON_SECRET", "");

        const response = await handleAnonymizeCronRequest(request("Bearer "));

        expect(response.status).toBe(503);
        expect(__unsecuredRunScheduledAnonymization).not.toHaveBeenCalled();
    });

    it("returns 409 when another run holds the lock", async () => {
        vi.mocked(__unsecuredRunScheduledAnonymization).mockResolvedValue(null);

        const response = await handleAnonymizeCronRequest(request(`Bearer ${secret}`));

        expect(response.status).toBe(409);
    });

    it("returns 500 with the counts when some members failed", async () => {
        const partial = { ...okResult, failedCadets: 1 };
        vi.mocked(__unsecuredRunScheduledAnonymization).mockResolvedValue(partial);

        const response = await handleAnonymizeCronRequest(request(`Bearer ${secret}`));

        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({ status: "partially-failed", ...partial });
    });

    it("returns 500 without error details when the run fails", async () => {
        vi.mocked(__unsecuredRunScheduledAnonymization).mockRejectedValue(new Error("connection refused to db.internal"));

        const response = await handleAnonymizeCronRequest(request(`Bearer ${secret}`));

        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({ status: "failed" });
    });
});
