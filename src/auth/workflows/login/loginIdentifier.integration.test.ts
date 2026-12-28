/**
 * Integration tests: handling of the login identifier (#761) — case, unknown users, password reset lookup.
 * Runs the real password step and reset request against the database; only Next.js and the emails are mocked.
 */
import { prisma } from "@/lib/db";
import { sendPasswordResetEmail } from "@/lib/email/passwordResetEmail";
import { staticData } from "../../../../vitest/setup-dal-integration";
import { getHeaderGetMockImplementation, getMockUserAgent } from "../../__testHelpers__/mockData";
import { getIronSession } from "../../shared/ironSession";
import * as Limits from "../../shared/limits";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { requestPasswordReset } from "../password/requestReset";
import { userLogin } from "./passwordStep";

const mockHeadersGet = vi.hoisted(() => vi.fn());
vi.mock("next/headers", () => ({
    cookies: vi.fn(async () => ({ get: () => undefined, set: vi.fn(), delete: vi.fn(), getAll: () => [], has: () => false })),
    headers: vi.fn(async () => ({ get: mockHeadersGet })),
}));
vi.mock("next/server", () => ({ userAgent: vi.fn(() => getMockUserAgent()) }));
vi.mock("@/lib/email/passwordResetEmail", () => ({ sendPasswordResetEmail: vi.fn(async () => { }) }));
vi.mock("@/lib/locales/config", () => ({ getCurrentLocale: vi.fn(async () => "de") }));
vi.mock("@/lib/siteUrl", () => ({ getSiteUrl: vi.fn(async () => "https://uniform.example.org") }));

const password = process.env.TEST_USER_PASSWORD ?? "Test!234";
let ipCounter = 0;

describe("login identifier (#761)", () => {
    const organisationId = staticData.organisationId;
    const login = (identifier: string) => userLogin({ organisationId, identifier, password });
    let ipAddress: string;

    beforeAll(async () => {
        await prisma.user.update({ where: { id: staticData.ids.userIds[3] }, data: { twoFAEnabled: true } });
    });

    beforeEach(async () => {
        vi.clearAllMocks();
        // new IP per test: isolates the IP limits and the audit entries
        ipAddress = `10.76.${staticData.index}.${++ipCounter}`;
        mockHeadersGet.mockImplementation(getHeaderGetMockImplementation({ ipAddress }));
        vi.mocked(getIronSession).mockResolvedValue({ save: vi.fn(), destroy: vi.fn() } as never);
        await Limits.resetUserLoginLimits(staticData.ids.userIds[3]);
    });

    // test1 has 2FA enabled: this answer means that the user was found and the password was correct
    it.each(["test1", "Test1", " TEST1 ", "test1@test.com", "Test1@TEST.com"])("accepts the identifier \"%s\"", async (identifier) => {
        expect(await login(identifier)).toMatchObject({ exceptionType: "TwoFactorRequired" });
    });

    it.each(["MyS3cretPassword", "Nobody@example.com"])("logs an unknown user without the typed identifier \"%s\"", async (identifier) => {
        expect(await login(identifier)).toEqual({ loginSuccessful: false, exceptionType: "AuthenticationFailed" });

        const entries = await prisma.auditLog.findMany({ where: { organisationId, ipAddress } });
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({ action: "LOGIN_ATTEMPT", state: "FAILURE", debugLevel: LogDebugLevel.INFO, userId: null });
        expect(JSON.stringify(entries).toLowerCase()).not.toContain(identifier.toLowerCase());
    });

    it("sends the password reset regardless of the case of the email", async () => {
        expect(await requestPasswordReset({ organisationId, email: "TEST1@Test.com" })).toEqual({ success: true });
        expect(sendPasswordResetEmail).toHaveBeenCalledWith(expect.objectContaining({ id: staticData.ids.userIds[3] }), expect.any(String));
    });
});
