import { randomBytes } from "crypto";
import { prisma } from "@/lib/db";
import { getIronSession } from "../shared/ironSession";
import { staticData } from "../../../vitest/setup-dal-integration";
import { AuthConfig } from "../shared/config";
import { userLogout } from "./logout";

const { mockCookieSet } = vi.hoisted(() => ({ mockCookieSet: vi.fn() }));

vi.mock("next/headers", () => ({
    headers: vi.fn().mockResolvedValue({ get: vi.fn().mockReturnValue("127.0.0.1") }),
    cookies: vi.fn().mockResolvedValue({ get: vi.fn(), set: mockCookieSet, delete: vi.fn() }),
}));

vi.mock("next/server", () => ({
    userAgent: vi.fn().mockReturnValue({ ua: "test-agent", browser: { name: "Chrome" }, os: { name: "Linux" } }),
}));

// user 0 is logged in with session 0 on device 0
describe("<Auth> logout", () => {
    const { userIds, deviceIds, sessionIds } = staticData.ids;
    const userId = userIds[0];
    const sessionId = sessionIds[0];
    const deviceId = deviceIds[0];
    const defaultSession = vi.mocked(getIronSession).getMockImplementation()!;
    const destroy = vi.fn();

    const mockSession = (overrides: Record<string, unknown> = {}) =>
        vi.mocked(getIronSession).mockImplementation(async () => ({
            ...(await defaultSession()),
            sessionId,
            deviceId,
            destroy,
            ...overrides,
        }) as never);

    const createRefreshToken = (sessionId: string) => prisma.refreshToken.create({
        data: {
            token: randomBytes(32).toString("hex"),
            userId,
            deviceId,
            sessionId,
            endOfLife: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
            status: "active",
            tokenFamilyId: randomBytes(16).toString("hex"),
            issuerIpAddress: "127.0.0.1",
        },
    });
    const logoutEntries = () => prisma.auditLog.findMany({ where: { userId, action: "LOGOUT" } });

    beforeEach(() => {
        mockSession();
    });

    afterEach(async () => {
        vi.mocked(getIronSession).mockImplementation(defaultSession);
        vi.clearAllMocks();
        await prisma.refreshToken.deleteMany({ where: { userId } });
        await prisma.auditLog.deleteMany({ where: { userId, action: "LOGOUT" } });
        await staticData.cleanup.user();
    });

    it("ends the session, revokes its refresh tokens as LOGOUT and deletes both cookies", async () => {
        const token = await createRefreshToken(sessionId);

        await userLogout();

        expect(destroy).toHaveBeenCalledTimes(1);
        expect(mockCookieSet).toHaveBeenCalledWith(AuthConfig.refreshTokenCookie, "", expect.objectContaining({ maxAge: 0, path: "/api/auth/refresh" }));
        expect((await prisma.session.findUniqueOrThrow({ where: { id: sessionId } })).valid).toBe(false);
        expect(await prisma.refreshToken.findUniqueOrThrow({ where: { id: token.id } })).toEqual(expect.objectContaining({
            status: "revoked",
            revokedReason: "LOGOUT",
        }));
    });

    it("keeps the other sessions of the user", async () => {
        const otherSessionId = sessionIds[1];
        const otherToken = await createRefreshToken(otherSessionId);

        await userLogout();

        expect((await prisma.session.findUniqueOrThrow({ where: { id: otherSessionId } })).valid).toBe(true);
        expect((await prisma.refreshToken.findUniqueOrThrow({ where: { id: otherToken.id } })).status).toBe("active");
    });

    it("writes one LOGOUT audit entry", async () => {
        await userLogout();

        const entries = await logoutEntries();
        expect(entries).toHaveLength(1);
        expect(entries[0]).toEqual(expect.objectContaining({
            state: "SUCCESS",
            deviceId,
            organisationId: staticData.organisationId,
            ipAddress: "127.0.0.1",
        }));
    });

    it("writes no audit entry for a session that was already ended (stale cookie, /api/auth/end-session)", async () => {
        await prisma.session.update({ where: { id: sessionId }, data: { valid: false } });

        await userLogout();

        expect(destroy).toHaveBeenCalledTimes(1);
        expect(mockCookieSet).toHaveBeenCalledWith(AuthConfig.refreshTokenCookie, "", expect.objectContaining({ maxAge: 0 }));
        expect(await logoutEntries()).toHaveLength(0);
    });

    it("only deletes the cookies when no user is logged in", async () => {
        mockSession({ user: undefined, sessionId: undefined });

        await userLogout();

        expect(destroy).toHaveBeenCalledTimes(1);
        expect(mockCookieSet).toHaveBeenCalledWith(AuthConfig.refreshTokenCookie, "", expect.objectContaining({ maxAge: 0 }));
        expect((await prisma.session.findUniqueOrThrow({ where: { id: sessionId } })).valid).toBe(true);
    });
});
