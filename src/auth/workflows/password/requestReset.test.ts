import { requestPasswordReset } from "./requestReset";
import { prismaMock } from "@test-utils/prisma-mock";
import { sendPasswordResetEmail } from "@/lib/email/passwordResetEmail";
import { LogDebugLevel } from "@/auth/shared/LogDebugLevel.enum";
import crypto from "crypto";
import { RateLimiterRes } from "rate-limiter-flexible";
import { scopedKey } from "@/auth/shared/rateLimiter";
import { AuditLogs } from "../../data";

vi.mock("@/lib/email/passwordResetEmail", () => ({
    sendPasswordResetEmail: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/auth/shared/request", async (importActual) => ({
    ...await importActual<typeof import("@/auth/shared/request")>(),
    getIPAddress: vi.fn().mockReturnValue("192.168.1.1"),
}));
vi.mock("@/auth/data/auditLog", () => ({
    logSecurityEntry: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("next/headers", () => ({
    headers: vi.fn().mockResolvedValue({
        get: vi.fn().mockReturnValue("192.168.1.1"),
    }),
}));

vi.mock("next/server", () => ({
    userAgent: vi.fn().mockReturnValue({}),
}));

vi.mock("@/lib/siteUrl", () => ({
    getSiteUrl: vi.fn().mockResolvedValue("https://uniform.example.org"),
}));

vi.mock("crypto", async (importOriginal) => {
    const actual = await importOriginal<typeof import("crypto")>();
    const randomBytes = vi.fn();
    return { ...actual, randomBytes, default: { ...actual, randomBytes } };
});

vi.mock("timers/promises", () => ({
    setTimeout: vi.fn().mockResolvedValue(undefined),
}));

// One mock per limiter, by keyPrefix, so the IP and email limits can be controlled separately
const limiters = vi.hoisted(() => new Map<string, { keyPrefix: string; points: number; get: ReturnType<typeof vi.fn>; consume: ReturnType<typeof vi.fn> }>());
vi.mock("@/auth/shared/rateLimiter", async (importActual) => {
    const actual = await importActual<typeof import("@/auth/shared/rateLimiter")>();
    return {
        ...actual,
        createRateLimiter: ({ keyPrefix, points }: { keyPrefix: string; points: number }) => {
            const limiter = { keyPrefix, points, get: vi.fn(), consume: vi.fn() };
            limiters.set(keyPrefix, limiter);
            return limiter;
        },
    };
});
const ipLimiter = () => limiters.get("password_reset_request_ip")!;
const emailLimiter = () => limiters.get("password_reset_request_email")!;

/** Rejection of rate-limiter-flexible when a limit is exceeded */
const limitExceeded = (consumedPoints: number) =>
    Object.assign(new RateLimiterRes(), { consumedPoints, remainingPoints: 0 });

const mockSendPasswordResetEmail = vi.mocked(sendPasswordResetEmail);
const mockRandomBytes = vi.mocked(crypto.randomBytes);
const mockLogAuditEntry = vi.mocked(AuditLogs.logSecurityEntry);

const validInput = {
    organisationId: "5c8b1f3e-2a4d-4e6f-9b7a-1c2d3e4f5a6b",
    email: "test@example.com",
};

const mockUser = {
    id: "user-123",
    email: "test@example.com",
    name: "Test User",
    organisationId: "5c8b1f3e-2a4d-4e6f-9b7a-1c2d3e4f5a6b",
};

describe("requestPasswordReset", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockRandomBytes.mockReturnValue(Buffer.alloc(32, "a") as never);
        prismaMock.user.findFirst.mockResolvedValue(mockUser as never);
        prismaMock.passwordResetToken.deleteMany.mockResolvedValue({ count: 0 });
        prismaMock.passwordResetToken.create.mockResolvedValue({} as never);
        prismaMock.auditLog.create.mockResolvedValue({} as never);
        mockLogAuditEntry.mockResolvedValue(undefined);
        ipLimiter().consume.mockResolvedValue({ remainingPoints: 4 });
        emailLimiter().consume.mockResolvedValue({ remainingPoints: 2 });
    });

    describe("rate limiting", () => {
        it("returns tooManyRequests when the IP limit is exceeded", async () => {
            ipLimiter().consume.mockRejectedValue(limitExceeded(6));
            const result = await requestPasswordReset(validInput);
            expect(result).toEqual({ success: false, error: "tooManyRequests" });
            expect(emailLimiter().consume).not.toHaveBeenCalled();
            expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
        });

        it("scopes the email limit to organisationId + normalised email", async () => {
            await requestPasswordReset({ ...validInput, email: "Test@Example.com" });
            expect(emailLimiter().consume).toHaveBeenCalledWith(scopedKey(validInput.organisationId, "test@example.com"), 1);
        });

        it("counts the email limit for unknown addresses too", async () => {
            prismaMock.user.findFirst.mockResolvedValue(null);
            await requestPasswordReset(validInput);
            expect(emailLimiter().consume).toHaveBeenCalledTimes(1);
        });

        it("silently skips the email when the email limit is exceeded", async () => {
            emailLimiter().consume.mockRejectedValue(limitExceeded(5));
            const result = await requestPasswordReset(validInput);
            expect(result).toEqual({ success: true });
            expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
            expect(mockSendPasswordResetEmail).not.toHaveBeenCalled();
            expect(prismaMock.passwordResetToken.create).not.toHaveBeenCalled();
        });

        it("audit-logs only the first request that exceeds the email limit", async () => {
            emailLimiter().consume.mockRejectedValueOnce(limitExceeded(4));
            emailLimiter().consume.mockRejectedValueOnce(limitExceeded(5));
            await requestPasswordReset(validInput);
            await requestPasswordReset(validInput);
            expect(mockLogAuditEntry).toHaveBeenCalledTimes(1);
            expect(mockLogAuditEntry).toHaveBeenCalledWith(expect.objectContaining({
                action: "PASSWORD_RESET_REQUEST",
                success: false,
                debugLevel: LogDebugLevel.WARNING,
                organisationId: validInput.organisationId,
            }));
        });
    });

    it("looks up the email trimmed and lowercased", async () => {
        await requestPasswordReset({ ...validInput, email: " Test@Example.com " });
        expect(prismaMock.user.findFirst).toHaveBeenCalledWith({
            where: { email: "test@example.com", organisationId: validInput.organisationId, recDelete: null, active: true },
        });
    });

    it("returns { success: true } when user does not exist (enumeration prevention)", async () => {
        prismaMock.user.findFirst.mockResolvedValue(null);
        const result = await requestPasswordReset(validInput);
        expect(result).toEqual({ success: true });
    });

    it("does not call sendPasswordResetEmail when user does not exist", async () => {
        prismaMock.user.findFirst.mockResolvedValue(null);
        await requestPasswordReset(validInput);
        expect(mockSendPasswordResetEmail).not.toHaveBeenCalled();
    });

    it("returns { success: true } when user exists", async () => {
        const result = await requestPasswordReset(validInput);
        expect(result).toEqual({ success: true });
    });

    it("stores tokenHash as SHA-256 hex, not plaintext token", async () => {
        const rawBytes = Buffer.from("abc".repeat(11)); // 33 bytes → base64url
        mockRandomBytes.mockReturnValue(rawBytes as never);

        await requestPasswordReset(validInput);

        const createCall = prismaMock.passwordResetToken.create.mock.calls[0][0];
        const storedHash = createCall.data.tokenHash;

        // Hash should be 64 hex chars (SHA-256)
        expect(storedHash).toHaveLength(64);
        expect(storedHash).toMatch(/^[0-9a-f]{64}$/);
    });

    it("deletes previous unused reset tokens before creating a new one", async () => {
        await requestPasswordReset(validInput);
        expect(prismaMock.passwordResetToken.deleteMany).toHaveBeenCalledWith({
            where: { userId: "user-123", usedAt: null },
        });
    });

    it("creates token with 1 hour expiry", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-01-01T12:00:00.000Z"));

        await requestPasswordReset(validInput);

        const createCall = prismaMock.passwordResetToken.create.mock.calls[0][0];
        const endOfLive = createCall.data.endOfLive as Date;
        const expected = new Date("2026-01-01T13:00:00.000Z");
        expect(endOfLive.getTime()).toBe(expected.getTime());

        vi.useRealTimers();
    });

    it("returns { success: false } for invalid email", async () => {
        const result = await requestPasswordReset({
            organisationId: "5c8b1f3e-2a4d-4e6f-9b7a-1c2d3e4f5a6b",
            email: "not-an-email",
        });
        expect(result).toEqual({ success: false });
    });

    it("returns { success: false } for invalid organisationId", async () => {
        const result = await requestPasswordReset({
            organisationId: "not-a-uuid",
            email: "test@example.com",
        });
        expect(result).toEqual({ success: false });
    });

    it("sends email with a reset link containing the raw token", async () => {
        await requestPasswordReset(validInput);
        expect(mockSendPasswordResetEmail).toHaveBeenCalledWith(
            expect.objectContaining({ id: "user-123" }),
            `https://uniform.example.org/de/reset-password?token=${Buffer.alloc(32, "a").toString("base64url")}`
        );
    });

    describe("audit logging", () => {
        it("logs WARNING when the email address is not found", async () => {
            prismaMock.user.findFirst.mockResolvedValue(null);
            await requestPasswordReset(validInput);

            expect(mockLogAuditEntry).toHaveBeenCalledWith(expect.objectContaining({
                action: "PASSWORD_RESET_REQUEST",
                success: false,
                debugLevel: LogDebugLevel.WARNING,
                organisationId: validInput.organisationId,
            }));
        });

        it("never logs the typed address of an unknown user or of a reached email limit", async () => {
            prismaMock.user.findFirst.mockResolvedValue(null);
            await requestPasswordReset(validInput);
            emailLimiter().consume.mockRejectedValueOnce(limitExceeded(4));
            await requestPasswordReset(validInput);

            expect(mockLogAuditEntry).toHaveBeenCalledTimes(2);
            expect(JSON.stringify(mockLogAuditEntry.mock.calls)).not.toContain(validInput.email);
        });

        it("logs SUCCESS after the reset email is sent", async () => {
            await requestPasswordReset(validInput);

            expect(mockLogAuditEntry).toHaveBeenCalledWith(expect.objectContaining({
                action: "PASSWORD_RESET_REQUEST",
                success: true,
                debugLevel: LogDebugLevel.SUCCESS,
                userId: "user-123",
                organisationId: validInput.organisationId,
            }));
        });

        it("logs CRITICAL when email delivery fails", async () => {
            mockSendPasswordResetEmail.mockRejectedValueOnce(new Error("SMTP error"));
            await requestPasswordReset(validInput);

            expect(mockLogAuditEntry).toHaveBeenCalledWith(expect.objectContaining({
                action: "PASSWORD_RESET_REQUEST",
                success: false,
                debugLevel: LogDebugLevel.CRITICAL,
                userId: "user-123",
            }));
        });
    });
});
