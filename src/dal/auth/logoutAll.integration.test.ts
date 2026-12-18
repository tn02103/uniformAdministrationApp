import { randomBytes } from "crypto";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { getIronSession } from "@/lib/ironSession";
import { RefreshTokenStatus } from "@/prisma/client";
import { staticData, wrongOrganisation } from "../../../vitest/setup-dal-integration";
import { AuthConfig } from "./config";
import { logoutAll } from "./logoutAll";

const mockCookieDelete = vi.fn();
vi.mock("next/headers", () => ({
    headers: vi.fn().mockResolvedValue({ get: vi.fn().mockReturnValue("127.0.0.1") }),
    cookies: vi.fn(async () => ({ delete: mockCookieDelete })),
}));

vi.mock("next/server", () => ({
    userAgent: vi.fn().mockReturnValue({ ua: "test-agent" }),
}));

const createRefreshToken = (userId: string, deviceId: string, sessionId: string, status: RefreshTokenStatus = "active") =>
    prisma.refreshToken.create({
        data: {
            token: randomBytes(32).toString("hex"),
            userId,
            deviceId,
            sessionId,
            endOfLife: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
            status,
            tokenFamilyId: randomBytes(16).toString("hex"),
            issuerIpAddress: "127.0.0.1",
        },
    });

// caller: admin (userIds[0]) with sessions 0 + 1 (valid) on devices 0 + 1
// other user: manager (userIds[1]) with sessions 2, 3 and 8 (valid)
describe("<Auth> logoutAll", () => {
    const { userIds, deviceIds, sessionIds } = staticData.ids;
    const callerId = userIds[0];
    const mockDestroy = vi.fn();
    const defaultSession = vi.mocked(getIronSession).getMockImplementation()!;

    const deleteTestTokens = () => prisma.refreshToken.deleteMany({
        where: { userId: { in: [userIds[0], userIds[1]] } },
    });

    beforeEach(async () => {
        global.__ROLE__ = AuthRole.user;
        vi.mocked(getIronSession).mockImplementation(async () => ({
            ...(await defaultSession()),
            sessionId: sessionIds[0],
            deviceId: deviceIds[0],
            destroy: mockDestroy,
        }) as never);
        await deleteTestTokens();
    });

    afterEach(async () => {
        vi.mocked(getIronSession).mockImplementation(defaultSession);
        vi.clearAllMocks();
        await deleteTestTokens();
        await staticData.cleanup.user();
        await prisma.auditLog.deleteMany({
            where: { userId: callerId, action: "LOGOUT_ALL_DEVICES" },
        });
    });

    afterAll(() => {
        delete global.__ROLE__;
    });

    it("revokes all active refresh tokens of the user on all devices", async () => {
        await Promise.all([
            createRefreshToken(callerId, deviceIds[0], sessionIds[0]),
            createRefreshToken(callerId, deviceIds[1], sessionIds[1]),
        ]);

        await logoutAll();

        const tokens = await prisma.refreshToken.findMany({ where: { userId: callerId } });
        expect(tokens).toHaveLength(2);
        expect(tokens.every((t) => t.status === "revoked")).toBe(true);
    });

    it("leaves already revoked and rotated refresh tokens unchanged", async () => {
        const [rotated, revoked] = await Promise.all([
            createRefreshToken(callerId, deviceIds[0], sessionIds[0], "rotated"),
            createRefreshToken(callerId, deviceIds[1], sessionIds[1], "revoked"),
        ]);

        await logoutAll();

        const tokens = await prisma.refreshToken.findMany({ where: { userId: callerId } });
        expect(tokens.find((t) => t.id === rotated.id)?.status).toBe("rotated");
        expect(tokens.find((t) => t.id === revoked.id)?.status).toBe("revoked");
    });

    it("ends all sessions of the user, including the current one", async () => {
        await logoutAll();

        const validSessions = await prisma.session.findMany({
            where: { userId: callerId, valid: true },
        });
        expect(validSessions).toHaveLength(0);
    });

    it("does not affect sessions and refresh tokens of other users", async () => {
        const otherToken = await createRefreshToken(userIds[1], deviceIds[2], sessionIds[2]);

        await logoutAll();

        const otherSessions = await prisma.session.findMany({
            where: { userId: userIds[1], valid: true },
        });
        expect(otherSessions.map((s) => s.id).sort()).toEqual([sessionIds[2], sessionIds[3], sessionIds[8]].sort());
        const token = await prisma.refreshToken.findUnique({ where: { id: otherToken.id } });
        expect(token?.status).toBe("active");
    });

    it("does not affect users of other organisations", async () => {
        const before = await prisma.session.count({
            where: { user: { organisationId: wrongOrganisation.organisationId }, valid: true },
        });

        await logoutAll();

        const after = await prisma.session.count({
            where: { user: { organisationId: wrongOrganisation.organisationId }, valid: true },
        });
        expect(after).toBe(before);
    });

    it("destroys the current iron-session and deletes the refresh token cookie", async () => {
        await logoutAll();

        expect(mockDestroy).toHaveBeenCalledTimes(1);
        expect(mockCookieDelete).toHaveBeenCalledWith({
            name: AuthConfig.refreshTokenCookie,
            path: "/api/auth/refresh",
        });
    });

    it("writes an audit log entry", async () => {
        await createRefreshToken(callerId, deviceIds[0], sessionIds[0]);

        await logoutAll();

        const entries = await prisma.auditLog.findMany({
            where: { userId: callerId, action: "LOGOUT_ALL_DEVICES" },
        });
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({
            organisationId: staticData.organisationId,
            deviceId: deviceIds[0],
            state: "SUCCESS",
            ipAddress: "127.0.0.1",
        });
        expect(entries[0].details).toContain("2 sessions ended, 1 refresh tokens revoked");
    });
});
