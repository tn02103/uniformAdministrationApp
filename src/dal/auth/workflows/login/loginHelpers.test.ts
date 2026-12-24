import { AuthenticationException } from "@/errors/Authentication";
import { setTimeout } from "timers/promises";
import { logSecurityAuditEntry } from "../../shared/audit";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { loginIpLimit } from "../../shared/limits";
import { ChallengeClosedException, generateEmailCode, LoginFailure, runLoginAction } from "./loginHelpers";

const { mockCookieDelete } = vi.hoisted(() => ({ mockCookieDelete: vi.fn() }));

vi.mock("next/headers", () => ({
    headers: vi.fn().mockResolvedValue({ get: vi.fn((name: string) => name === "x-forwarded-for" ? "192.168.1.1" : null) }),
    cookies: vi.fn().mockResolvedValue({ get: vi.fn(), delete: mockCookieDelete }),
}));
vi.mock("next/server", () => ({
    userAgent: vi.fn().mockReturnValue({ ua: "test-ua", browser: {}, device: {}, os: {}, engine: {}, cpu: {}, isBot: false }),
}));
vi.mock("timers/promises", () => ({
    setTimeout: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../shared/audit", () => ({
    logSecurityAuditEntry: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../shared/limits", () => ({
    loginIpLimit: { isReached: vi.fn().mockResolvedValue(false), consume: vi.fn() },
}));

const mockAudit = vi.mocked(logSecurityAuditEntry);
const mockIsReached = vi.mocked(loginIpLimit.isReached);

type Result = { ok: true } | ({ ok: false } & LoginFailure);
const toResult = (failure: LoginFailure): Result => ({ ok: false, ...failure });
const logData = { ipAddress: "192.168.1.1", userAgent: {} as never };

afterEach(() => vi.clearAllMocks());

describe("runLoginAction", () => {
    it("passes the request context to the action and returns its result", async () => {
        const run = vi.fn().mockResolvedValue({ ok: true });
        await expect(runLoginAction<Result>({ action: "LOGIN_ATTEMPT", toResult }, run)).resolves.toEqual({ ok: true });
        expect(run).toHaveBeenCalledWith(expect.objectContaining({
            ipAddress: "192.168.1.1",
            logData: expect.objectContaining({ ipAddress: "192.168.1.1" }),
        }));
        expect(mockAudit).not.toHaveBeenCalled();
    });

    it("waits a random delay only when timingDelay is set", async () => {
        const run = vi.fn().mockResolvedValue({ ok: true });
        await runLoginAction<Result>({ action: "LOGIN_ATTEMPT", toResult }, run);
        expect(setTimeout).not.toHaveBeenCalled();

        await runLoginAction<Result>({ action: "LOGIN_ATTEMPT", timingDelay: true, toResult }, run);
        expect(setTimeout).toHaveBeenCalledTimes(1);
    });

    it("answers TooManyRequests without running the action when the IP limit is reached, and does not audit-log it", async () => {
        mockIsReached.mockResolvedValueOnce(true);
        const run = vi.fn();
        await expect(runLoginAction<Result>({ action: "LOGIN_ATTEMPT", toResult }, run))
            .resolves.toEqual({ ok: false, exceptionType: "TooManyRequests" });
        expect(run).not.toHaveBeenCalled();
        expect(mockAudit).not.toHaveBeenCalled();
    });

    it("turns an AuthenticationException into a failure and writes one audit entry with its message and level", async () => {
        const onAuthenticationFailure = vi.fn().mockResolvedValue(undefined);
        const run = vi.fn().mockRejectedValue(new AuthenticationException("Wrong password", "AuthenticationFailed", LogDebugLevel.INFO, logData));

        await expect(runLoginAction<Result>({ action: "LOGIN_ATTEMPT", onAuthenticationFailure, toResult }, run))
            .resolves.toEqual({ ok: false, exceptionType: "AuthenticationFailed" });
        expect(onAuthenticationFailure).toHaveBeenCalledTimes(1);
        expect(mockAudit).toHaveBeenCalledWith(expect.objectContaining({
            action: "LOGIN_ATTEMPT",
            success: false,
            debugLevel: LogDebugLevel.INFO,
            details: "Wrong password",
            ipAddress: "192.168.1.1",
        }));
        expect(mockCookieDelete).not.toHaveBeenCalled();
    });

    it("deletes the challenge cookie and asks for a restart on a ChallengeClosedException", async () => {
        const run = vi.fn().mockRejectedValue(new ChallengeClosedException("Challenge expired", "AuthenticationFailed", LogDebugLevel.INFO, logData));

        await expect(runLoginAction<Result>({ action: "LOGIN_MFA_VERIFY", toResult }, run))
            .resolves.toEqual({ ok: false, exceptionType: "AuthenticationFailed", restartLogin: true });
        expect(mockCookieDelete).toHaveBeenCalledTimes(1);
        expect(mockAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "LOGIN_MFA_VERIFY", details: "Challenge expired" }));
    });

    it("answers UnknownError for any other error, without audit entry or failure hook", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const onAuthenticationFailure = vi.fn();
        const run = vi.fn().mockRejectedValue(new Error("db down"));

        await expect(runLoginAction<Result>({ action: "LOGIN_ATTEMPT", onAuthenticationFailure, toResult }, run))
            .resolves.toEqual({ ok: false, exceptionType: "UnknownError" });
        expect(onAuthenticationFailure).not.toHaveBeenCalled();
        expect(mockAudit).not.toHaveBeenCalled();
        expect(consoleError).toHaveBeenCalled();
        consoleError.mockRestore();
    });
});

describe("generateEmailCode", () => {
    it("always creates 6 digits, including leading zeros", () => {
        for (let i = 0; i < 500; i++) {
            expect(generateEmailCode()).toMatch(/^\d{6}$/);
        }
    });
});
