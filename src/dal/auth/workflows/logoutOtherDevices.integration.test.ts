import { randomBytes } from "crypto";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { getIronSession } from "@/lib/ironSession";
import { RefreshTokenStatus } from "@/prisma/client";
import { staticData, wrongOrganisation } from "../../../../vitest/setup-dal-integration";
import { runServerActionTest } from "../../_helper/testHelper";
import { userLogoutOtherDevices } from "./logoutOtherDevices";

vi.mock("next/headers", () => ({
    headers: vi.fn().mockResolvedValue({ get: vi.fn().mockReturnValue("127.0.0.1") }),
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

// caller: admin (userIds[0]), current session 0 on device 0, other valid session 1 on device 1
// other user: manager (userIds[1]) with sessions 2, 3 and 8 (valid)
describe("<Auth> logoutOtherDevices", () => {
    const { userIds, deviceIds, sessionIds } = staticData.ids;
    const callerId = userIds[0];
    const currentSessionId = sessionIds[0];
    const defaultSession = vi.mocked(getIronSession).getMockImplementation()!;

    const mockSession = (sessionId: string | undefined) =>
        vi.mocked(getIronSession).mockImplementation(async () => ({
            ...(await defaultSession()),
            sessionId,
            deviceId: deviceIds[0],
        }) as never);

    const deleteTestTokens = () => prisma.refreshToken.deleteMany({
        where: { userId: { in: [userIds[0], userIds[1]] } },
    });

    beforeEach(async () => {
        global.__ROLE__ = AuthRole.user;
        mockSession(currentSessionId);
        await deleteTestTokens();
    });

    afterEach(async () => {
        vi.mocked(getIronSession).mockImplementation(defaultSession);
        await deleteTestTokens();
        await staticData.cleanup.user();
        await prisma.auditLog.deleteMany({
            where: { userId: callerId, action: "LOGOUT_OTHER_DEVICES" },
        });
    });

    afterAll(() => {
        delete global.__ROLE__;
    });

    it("ends all other sessions and keeps the current one", async () => {
        await userLogoutOtherDevices();

        const validSessions = await prisma.session.findMany({
            where: { userId: callerId, valid: true },
        });
        expect(validSessions.map((s) => s.id)).toEqual([currentSessionId]);
    });

    it("revokes the active refresh tokens of other sessions and keeps the current session's token", async () => {
        const [current, other] = await Promise.all([
            createRefreshToken(callerId, deviceIds[0], currentSessionId),
            createRefreshToken(callerId, deviceIds[1], sessionIds[1]),
        ]);

        await userLogoutOtherDevices();

        expect((await prisma.refreshToken.findUnique({ where: { id: current.id } }))?.status).toBe("active");
        expect(await prisma.refreshToken.findUnique({ where: { id: other.id } })).toMatchObject({ status: "revoked", revokedReason: "LOGOUT_OTHER_DEVICES" });
    });

    it("leaves already revoked and rotated refresh tokens unchanged", async () => {
        const [rotated, revoked] = await Promise.all([
            createRefreshToken(callerId, deviceIds[1], sessionIds[1], "rotated"),
            createRefreshToken(callerId, deviceIds[1], sessionIds[1], "revoked"),
        ]);

        await userLogoutOtherDevices();

        expect((await prisma.refreshToken.findUnique({ where: { id: rotated.id } }))?.status).toBe("rotated");
        expect((await prisma.refreshToken.findUnique({ where: { id: revoked.id } }))?.status).toBe("revoked");
    });

    it("does not affect sessions and refresh tokens of other users", async () => {
        const otherToken = await createRefreshToken(userIds[1], deviceIds[2], sessionIds[2]);

        await userLogoutOtherDevices();

        const otherSessions = await prisma.session.findMany({
            where: { userId: userIds[1], valid: true },
        });
        expect(otherSessions.map((s) => s.id).sort()).toEqual([sessionIds[2], sessionIds[3], sessionIds[8]].sort());
        expect((await prisma.refreshToken.findUnique({ where: { id: otherToken.id } }))?.status).toBe("active");
    });

    it("does not affect users of other organisations", async () => {
        const where = { user: { organisationId: wrongOrganisation.organisationId }, valid: true };
        const before = await prisma.session.count({ where });

        await userLogoutOtherDevices();

        expect(await prisma.session.count({ where })).toBe(before);
    });

    it("fails without changing anything when the current session has no session id", async () => {
        mockSession(undefined);

        const { success } = await runServerActionTest(userLogoutOtherDevices());

        expect(success).toBe(false);
        const validSessions = await prisma.session.count({ where: { userId: callerId, valid: true } });
        expect(validSessions).toBe(2);
    });

    it("writes an audit log entry", async () => {
        await createRefreshToken(callerId, deviceIds[1], sessionIds[1]);

        await userLogoutOtherDevices();

        const entries = await prisma.auditLog.findMany({
            where: { userId: callerId, action: "LOGOUT_OTHER_DEVICES" },
        });
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({
            organisationId: staticData.organisationId,
            deviceId: deviceIds[0],
            state: "SUCCESS",
        });
        expect(entries[0].details).toContain("1 sessions ended, 1 refresh tokens revoked");
    });
});
