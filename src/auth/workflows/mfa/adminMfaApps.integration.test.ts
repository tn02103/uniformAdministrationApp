import { randomBytes } from "crypto";
import { runServerActionTest } from "@/dal/_helper/testHelper";
import { getRequiredStepUpMethod } from "@/errors/StepUpRequiredException";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { sendMfaAppRemovedByAdminEmail } from "@/lib/email/mfaAppRemovedByAdminEmail";
import { staticData, wrongOrganisation } from "../../../../vitest/setup-dal-integration";
import { adminGetMfaApps } from "./adminGetMfaApps";
import { adminRemoveMfaApp } from "./adminRemoveMfaApp";

vi.mock("next/headers", () => ({
    headers: vi.fn().mockResolvedValue({ get: vi.fn().mockReturnValue("127.0.0.1") }),
}));
vi.mock("next/server", () => ({
    userAgent: vi.fn().mockReturnValue({ ua: "test-agent" }),
}));
vi.mock("@/lib/email/mfaAppRemovedByAdminEmail", () => ({
    sendMfaAppRemovedByAdminEmail: vi.fn(),
}));

// caller: admin (userIds[0]), target: manager (userIds[1], sessions 2, 3, 8 on devices 2 + 3)
const { userIds, deviceIds, sessionIds } = staticData.ids;
const adminId = userIds[0];
const targetId = userIds[1];
const otherUserId = userIds[2];
const { organisationId } = staticData;

const createApp = (userId: string, appName: string, verifiedAt: Date | null = new Date()) =>
    prisma.twoFactorApp.create({ data: { userId, appName, secret: `SECRET-${appName}`, verifiedAt } });

const createRefreshToken = (userId: string, deviceId: string, sessionId: string) =>
    prisma.refreshToken.create({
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

const getDefaultMethod = async () =>
    (await prisma.user.findUniqueOrThrow({ where: { id: targetId } })).default2FAMethod;
const setDefaultMethod = (default2FAMethod: string) =>
    prisma.user.update({ where: { id: targetId }, data: { twoFAEnabled: true, default2FAMethod } });
const setRule = (twoFactorAuthRule: "optional" | "administrators" | "required") =>
    prisma.organisationConfiguration.update({ where: { organisationId }, data: { twoFactorAuthRule } });
const countAppsInOtherOrg = () =>
    prisma.twoFactorApp.count({ where: { userId: wrongOrganisation.ids.userIds[1] } });

let initialRule: Parameters<typeof setRule>[0];

beforeAll(async () => {
    const config = await prisma.organisationConfiguration.findUniqueOrThrow({ where: { organisationId } });
    initialRule = config.twoFactorAuthRule;
});

beforeEach(() => {
    vi.clearAllMocks();
    global.__ROLE__ = AuthRole.admin;
    global.__USERNAME__ = "jdoe";
});

afterEach(async () => {
    await prisma.refreshToken.deleteMany({ where: { userId: { in: [adminId, targetId, otherUserId] } } });
    await prisma.auditLog.deleteMany({ where: { organisationId, action: "ADMIN_REMOVE_2FA_APP" } });
    await setRule(initialRule);
    await staticData.cleanup.user();
});

afterAll(() => {
    delete global.__ROLE__;
    delete global.__USERNAME__;
});

describe("adminGetMfaApps", () => {
    it("returns all apps of the user, also unverified ones, without the secret", async () => {
        await setRule("optional");
        const verified = await createApp(targetId, "Phone");
        const unverified = await createApp(targetId, "Tablet", null);
        await createApp(otherUserId, "Foreign");
        await setDefaultMethod(verified.id);

        const result = await adminGetMfaApps({ userId: targetId });

        expect(result.default2FAMethod).toBe(verified.id);
        expect(result.mfaActive).toBe(true);
        expect(result.apps).toEqual([verified, unverified].map(app => ({
            id: app.id,
            appName: app.appName,
            createdAt: app.createdAt,
            verifiedAt: app.verifiedAt,
            lastUsedAt: null,
        })));
    });

    it.each([
        { rule: "optional", expected: false },
        { rule: "administrators", expected: false },
        { rule: "required", expected: true },
    ] as const)("MFA disabled by a non-admin user, rule $rule: mfaActive is $expected", async ({ rule, expected }) => {
        await setRule(rule);
        expect((await adminGetMfaApps({ userId: targetId })).mfaActive).toBe(expected);
    });

    it("rule administrators: MFA of another admin is active", async () => {
        await setRule("administrators");
        await prisma.user.update({ where: { id: targetId }, data: { role: AuthRole.admin } });
        expect((await adminGetMfaApps({ userId: targetId })).mfaActive).toBe(true);
    });

    it("rejects the admin's own user", async () => {
        const { success } = await runServerActionTest(adminGetMfaApps({ userId: adminId }));
        expect(success).toBe(false);
    });

    it("rejects a user of another organisation", async () => {
        const { success } = await runServerActionTest(adminGetMfaApps({ userId: wrongOrganisation.ids.userIds[1] }));
        expect(success).toBe(false);
    });

    it.each([AuthRole.user, AuthRole.inspector, AuthRole.materialManager])("rejects role %s", async (role) => {
        global.__ROLE__ = role;
        const { success } = await runServerActionTest(adminGetMfaApps({ userId: targetId }));
        expect(success).toBe(false);
    });
});

describe("adminRemoveMfaApp", () => {
    /** The app still exists, the target's sessions are untouched, and nobody was notified */
    const expectNothingChanged = async (appId: string) => {
        expect(await prisma.twoFactorApp.count({ where: { id: appId } })).toBe(1);
        expect(await prisma.session.count({ where: { userId: targetId, valid: true } })).toBe(3);
        expect(await prisma.auditLog.count({ where: { organisationId, action: "ADMIN_REMOVE_2FA_APP" } })).toBe(0);
        expect(sendMfaAppRemovedByAdminEmail).not.toHaveBeenCalled();
    };

    it("removes only this app and keeps a default method that is another app", async () => {
        const lost = await createApp(targetId, "Lost phone");
        const kept = await createApp(targetId, "Tablet");
        const foreign = await createApp(otherUserId, "Foreign");
        await setDefaultMethod(kept.id);

        await adminRemoveMfaApp({ userId: targetId, appId: lost.id });

        const remaining = await prisma.twoFactorApp.findMany({ where: { userId: { in: [targetId, otherUserId] } } });
        expect(remaining.map(app => app.id).sort()).toEqual([kept.id, foreign.id].sort());
        expect(await getDefaultMethod()).toBe(kept.id);
    });

    it("reassigns the default to the most recently verified remaining app", async () => {
        const lost = await createApp(targetId, "Lost phone");
        await createApp(targetId, "Old", new Date("2026-01-01"));
        const latest = await createApp(targetId, "Latest", new Date("2026-06-01"));
        await createApp(targetId, "Unverified", null);
        await setDefaultMethod(lost.id);

        await adminRemoveMfaApp({ userId: targetId, appId: lost.id });

        expect(await getDefaultMethod()).toBe(latest.id);
    });

    it("falls back to email if no verified app remains; MFA stays enabled", async () => {
        const lost = await createApp(targetId, "Lost phone");
        await setDefaultMethod(lost.id);

        await adminRemoveMfaApp({ userId: targetId, appId: lost.id });

        expect(await prisma.user.findUnique({ where: { id: targetId } }))
            .toMatchObject({ default2FAMethod: "email", twoFAEnabled: true });
    });

    it("ends all sessions and revokes all refresh tokens of the user, but not those of the admin", async () => {
        const lost = await createApp(targetId, "Lost phone");
        await createRefreshToken(targetId, deviceIds[2], sessionIds[2]);
        await createRefreshToken(targetId, deviceIds[3], sessionIds[3]);
        const adminToken = await createRefreshToken(adminId, deviceIds[0], sessionIds[0]);

        await adminRemoveMfaApp({ userId: targetId, appId: lost.id });

        expect(await prisma.session.count({ where: { userId: targetId, valid: true } })).toBe(0);
        const tokens = await prisma.refreshToken.findMany({ where: { userId: targetId } });
        expect(tokens).toHaveLength(2);
        expect(tokens.every(t => t.status === "revoked" && t.revokedReason === "ADMIN_LOGOUT_ALL")).toBe(true);
        expect(await prisma.session.count({ where: { userId: adminId, valid: true } })).toBe(2);
        expect((await prisma.refreshToken.findUnique({ where: { id: adminToken.id } }))?.status).toBe("active");
    });

    it("writes the audit entry for the affected user with the admin's username and notifies the user", async () => {
        const lost = await createApp(targetId, "Lost phone");

        await adminRemoveMfaApp({ userId: targetId, appId: lost.id });

        const entries = await prisma.auditLog.findMany({ where: { organisationId, action: "ADMIN_REMOVE_2FA_APP" } });
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({ userId: targetId, state: "SUCCESS" });
        expect(entries[0].details).toContain('TOTP app "Lost phone" removed by admin "jdoe"');
        expect(sendMfaAppRemovedByAdminEmail).toHaveBeenCalledExactlyOnceWith({
            userId: targetId,
            appName: "Lost phone",
            adminName: "VK Verwaltung",
            removedAt: expect.any(Date),
        });
    });

    it("needs a step-up confirmation, viewing the configuration does not (#824)", async () => {
        const app = await createApp(targetId, "Phone");
        await prisma.session.updateMany({ where: { userId: adminId }, data: { elevatedSessionTill: null } });

        const error = await adminRemoveMfaApp({ userId: targetId, appId: app.id }).catch((e: unknown) => e);

        expect(getRequiredStepUpMethod(error)).toBe("password");
        await expectNothingChanged(app.id);
        expect((await adminGetMfaApps({ userId: targetId })).apps).toHaveLength(1);
    });

    it("rejects an app of another user of the organisation", async () => {
        const foreign = await createApp(otherUserId, "Foreign");
        const { success } = await runServerActionTest(adminRemoveMfaApp({ userId: targetId, appId: foreign.id }));
        expect(success).toBe(false);
        await expectNothingChanged(foreign.id);
    });

    it("rejects the admin's own user", async () => {
        const own = await createApp(adminId, "Own");
        const { success } = await runServerActionTest(adminRemoveMfaApp({ userId: adminId, appId: own.id }));
        expect(success).toBe(false);
        await expectNothingChanged(own.id);
        expect(await prisma.session.count({ where: { userId: adminId, valid: true } })).toBe(2);
    });

    it("rejects a user of another organisation", async () => {
        const app = await createApp(targetId, "Phone");
        const before = await countAppsInOtherOrg();
        const { success } = await runServerActionTest(
            adminRemoveMfaApp({ userId: wrongOrganisation.ids.userIds[1], appId: app.id }));
        expect(success).toBe(false);
        await expectNothingChanged(app.id);
        expect(await countAppsInOtherOrg()).toBe(before);
    });

    it("rejects an admin of another organisation", async () => {
        const app = await createApp(targetId, "Phone");
        global.__ORGANISATION__ = wrongOrganisation.organisationId;
        try {
            const { success } = await runServerActionTest(adminRemoveMfaApp({ userId: targetId, appId: app.id }));
            expect(success).toBe(false);
        } finally {
            delete global.__ORGANISATION__;
        }
        await expectNothingChanged(app.id);
    });

    it.each([AuthRole.user, AuthRole.inspector, AuthRole.materialManager])("rejects role %s", async (role) => {
        const app = await createApp(targetId, "Phone");
        global.__ROLE__ = role;
        const { success } = await runServerActionTest(adminRemoveMfaApp({ userId: targetId, appId: app.id }));
        expect(success).toBe(false);
        await expectNothingChanged(app.id);
    });
});
