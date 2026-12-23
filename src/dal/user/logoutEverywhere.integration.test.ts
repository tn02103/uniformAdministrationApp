import { randomBytes } from "crypto";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { RefreshTokenStatus } from "@/prisma/client";
import { staticData, wrongOrganisation } from "../../../vitest/setup-dal-integration";
import { runServerActionTest } from "../_helper/testHelper";
import { adminLogoutUserEverywhere } from "./logoutEverywhere";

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

// caller: admin (userIds[0], sessions 0 + 1), target: manager (userIds[1], sessions 2, 3, 8 on devices 2 + 3)
describe("<User> adminLogoutUserEverywhere", () => {
    const { userIds, deviceIds, sessionIds } = staticData.ids;
    const adminId = userIds[0];
    const targetId = userIds[1];

    const deleteTestTokens = () => prisma.refreshToken.deleteMany({
        where: { userId: { in: [adminId, targetId] } },
    });

    beforeEach(async () => {
        global.__ROLE__ = AuthRole.admin;
        global.__USERNAME__ = "admin";
        await deleteTestTokens();
    });

    afterEach(async () => {
        await deleteTestTokens();
        await staticData.cleanup.user();
        await prisma.auditLog.deleteMany({
            where: { userId: targetId, action: "ADMIN_LOGOUT_ALL_DEVICES" },
        });
    });

    afterAll(() => {
        delete global.__ROLE__;
        delete global.__USERNAME__;
    });

    it("ends all sessions and revokes all active refresh tokens of the target user", async () => {
        await Promise.all([
            createRefreshToken(targetId, deviceIds[2], sessionIds[2]),
            createRefreshToken(targetId, deviceIds[3], sessionIds[3]),
        ]);

        await adminLogoutUserEverywhere({ userId: targetId });

        const validSessions = await prisma.session.count({ where: { userId: targetId, valid: true } });
        expect(validSessions).toBe(0);
        const tokens = await prisma.refreshToken.findMany({ where: { userId: targetId } });
        expect(tokens).toHaveLength(2);
        expect(tokens.every((t) => t.status === "revoked" && t.revokedReason === "ADMIN_LOGOUT_ALL" && t.revokedAt)).toBe(true);
    });

    it("leaves already revoked and rotated refresh tokens unchanged", async () => {
        const [rotated, revoked] = await Promise.all([
            createRefreshToken(targetId, deviceIds[2], sessionIds[2], "rotated"),
            createRefreshToken(targetId, deviceIds[3], sessionIds[3], "revoked"),
        ]);

        await adminLogoutUserEverywhere({ userId: targetId });

        expect((await prisma.refreshToken.findUnique({ where: { id: rotated.id } }))?.status).toBe("rotated");
        expect((await prisma.refreshToken.findUnique({ where: { id: revoked.id } }))?.status).toBe("revoked");
    });

    it("does not affect the admin's own sessions and refresh tokens", async () => {
        const adminToken = await createRefreshToken(adminId, deviceIds[0], sessionIds[0]);

        await adminLogoutUserEverywhere({ userId: targetId });

        const adminSessions = await prisma.session.findMany({ where: { userId: adminId, valid: true } });
        expect(adminSessions.map((s) => s.id).sort()).toEqual([sessionIds[0], sessionIds[1]].sort());
        expect((await prisma.refreshToken.findUnique({ where: { id: adminToken.id } }))?.status).toBe("active");
    });

    it("writes an audit entry for the target user that names the admin", async () => {
        await adminLogoutUserEverywhere({ userId: targetId });

        const entries = await prisma.auditLog.findMany({
            where: { userId: targetId, action: "ADMIN_LOGOUT_ALL_DEVICES" },
        });
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({
            organisationId: staticData.organisationId,
            state: "SUCCESS",
        });
        expect(entries[0].details).toContain("Admin admin");
        expect(entries[0].details).toContain("3 sessions ended");
    });

    it("rejects the admin's own user", async () => {
        const { success } = await runServerActionTest(adminLogoutUserEverywhere({ userId: adminId }));

        expect(success).toBe(false);
        const validSessions = await prisma.session.count({ where: { userId: adminId, valid: true } });
        expect(validSessions).toBe(2);
    });

    it("rejects a user of another organisation", async () => {
        const wrongOrgUserId = wrongOrganisation.ids.userIds[1];
        const before = await prisma.session.count({ where: { userId: wrongOrgUserId, valid: true } });

        const { success } = await runServerActionTest(adminLogoutUserEverywhere({ userId: wrongOrgUserId }));

        expect(success).toBe(false);
        const after = await prisma.session.count({ where: { userId: wrongOrgUserId, valid: true } });
        expect(after).toBe(before);
    });

    it.each([AuthRole.user, AuthRole.inspector, AuthRole.materialManager])("rejects role %s", async (role) => {
        global.__ROLE__ = role;

        const { success } = await runServerActionTest(adminLogoutUserEverywhere({ userId: targetId }));

        expect(success).toBe(false);
        const validSessions = await prisma.session.count({ where: { userId: targetId, valid: true } });
        expect(validSessions).toBe(3);
    });
});
