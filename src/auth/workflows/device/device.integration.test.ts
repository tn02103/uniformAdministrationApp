import { randomBytes } from "crypto";
import { runServerActionTest } from "@/dal/_helper/testHelper";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { staticData, wrongOrganisation } from "../../../../vitest/setup-dal-integration";
import { getIronSession } from "../../shared/ironSession";
import { getOwnProfileData } from "../profile";
import { removeDevice } from "./removeDevice";
import { renameDevice } from "./renameDevice";

vi.mock("next/headers", () => ({
    headers: vi.fn().mockResolvedValue({ get: vi.fn().mockReturnValue("127.0.0.1") }),
}));

vi.mock("next/server", () => ({
    userAgent: vi.fn().mockReturnValue({ ua: "test-agent" }),
}));

// caller: admin (userIds[0]), current session 0 on device 0, other valid session 1 on device 1
// other user: manager (userIds[1]) with devices 2 and 3
const { userIds, deviceIds, sessionIds } = staticData.ids;
const callerId = userIds[0];
const [currentDeviceId, otherDeviceId, foreignDeviceId] = deviceIds;
const defaultSession = vi.mocked(getIronSession).getMockImplementation()!;

const createRefreshToken = (userId: string, deviceId: string, sessionId: string) =>
    prisma.refreshToken.create({
        data: {
            token: randomBytes(32).toString("hex"),
            userId,
            deviceId,
            sessionId,
            endOfLife: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
            tokenFamilyId: randomBytes(16).toString("hex"),
            issuerIpAddress: "127.0.0.1",
        },
    });
const getDevice = (id: string) => prisma.device.findUniqueOrThrow({ where: { id } });
const getToken = (id: string) => prisma.refreshToken.findUniqueOrThrow({ where: { id } });

beforeEach(() => {
    global.__ROLE__ = AuthRole.user;
    vi.mocked(getIronSession).mockImplementation(async () => ({
        ...(await defaultSession()),
        deviceId: currentDeviceId,
    }) as never);
});

afterEach(async () => {
    vi.mocked(getIronSession).mockImplementation(defaultSession);
    await prisma.auditLog.deleteMany({ where: { userId: callerId, action: "REMOVE_DEVICE" } });
    await staticData.cleanup.user();
});

afterAll(() => {
    delete global.__ROLE__;
});

describe("<Auth> device list of getOwnProfileData", () => {
    it("returns only the own devices, last used first, and marks the current one", async () => {
        const profile = await getOwnProfileData();

        expect(profile?.devices.map(({ id, isCurrent }) => ({ id, isCurrent }))).toEqual([
            { id: currentDeviceId, isCurrent: true },
            { id: otherDeviceId, isCurrent: false },
        ]);
        expect(profile?.devices[0]).toMatchObject({ name: "Admin Desktop Chrome", lastIpAddress: "192.168.1.100", valid: true });
    });

    it("orders the devices by last use", async () => {
        await prisma.device.update({ where: { id: otherDeviceId }, data: { lastUsedAt: new Date() } });

        const profile = await getOwnProfileData();

        expect(profile?.devices.map(({ id }) => id)).toEqual([otherDeviceId, currentDeviceId]);
    });

    it("does not return the device secret hash", async () => {
        const profile = await getOwnProfileData();
        expect(profile?.devices[0]).not.toHaveProperty("secretHash");
    });
});

describe("<Auth> renameDevice", () => {
    it("saves the trimmed name", async () => {
        await renameDevice({ deviceId: otherDeviceId, name: "  Phone  " });
        expect((await getDevice(otherDeviceId)).name).toBe("Phone");
    });

    it("can rename the current device", async () => {
        await renameDevice({ deviceId: currentDeviceId, name: "Work Laptop" });
        expect((await getDevice(currentDeviceId)).name).toBe("Work Laptop");
    });

    it.each(["   ", "a".repeat(51)])("rejects the invalid name '%s'", async (name) => {
        const { success } = await runServerActionTest(renameDevice({ deviceId: otherDeviceId, name }));

        expect(success).toBe(false);
        expect((await getDevice(otherDeviceId)).name).toBe("Admin Mobile Safari");
    });

    it.each([
        ["another user", foreignDeviceId],
        ["another organisation", wrongOrganisation.ids.deviceIds[0]],
    ])("cannot rename a device of %s", async (_, deviceId) => {
        const before = await getDevice(deviceId);

        const { success } = await runServerActionTest(renameDevice({ deviceId, name: "Hacked" }));

        expect(success).toBe(false);
        expect(await getDevice(deviceId)).toEqual(before);
    });

    it("cannot rename a removed device", async () => {
        await prisma.device.update({ where: { id: otherDeviceId }, data: { valid: false } });

        const { success } = await runServerActionTest(renameDevice({ deviceId: otherDeviceId, name: "Phone" }));

        expect(success).toBe(false);
    });
});

describe("<Auth> removeDevice", () => {
    it("marks the device invalid, ends its sessions and revokes its refresh tokens", async () => {
        const token = await createRefreshToken(callerId, otherDeviceId, sessionIds[1]);

        await removeDevice({ deviceId: otherDeviceId });

        expect((await getDevice(otherDeviceId)).valid).toBe(false);
        expect(await prisma.session.count({ where: { deviceId: otherDeviceId, valid: true } })).toBe(0);
        expect(await getToken(token.id)).toMatchObject({ status: "revoked", revokedReason: "DEVICE_REMOVED" });
        expect((await getToken(token.id)).revokedAt).not.toBeNull();
    });

    it("keeps the current device with its session and refresh token", async () => {
        const token = await createRefreshToken(callerId, currentDeviceId, sessionIds[0]);

        await removeDevice({ deviceId: otherDeviceId });

        expect((await getDevice(currentDeviceId)).valid).toBe(true);
        expect((await prisma.session.findUniqueOrThrow({ where: { id: sessionIds[0] } })).valid).toBe(true);
        expect((await getToken(token.id)).status).toBe("active");
    });

    it("writes an audit entry", async () => {
        await createRefreshToken(callerId, otherDeviceId, sessionIds[1]);

        await removeDevice({ deviceId: otherDeviceId });

        const entries = await prisma.auditLog.findMany({ where: { userId: callerId, action: "REMOVE_DEVICE" } });
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({
            organisationId: staticData.organisationId,
            deviceId: currentDeviceId,
            state: "SUCCESS",
            details: `Device ${otherDeviceId} removed: 1 sessions ended, 1 refresh tokens revoked`,
        });
    });

    it("cannot remove the current device", async () => {
        const { success } = await runServerActionTest(removeDevice({ deviceId: currentDeviceId }));

        expect(success).toBe(false);
        expect((await getDevice(currentDeviceId)).valid).toBe(true);
        expect((await prisma.session.findUniqueOrThrow({ where: { id: sessionIds[0] } })).valid).toBe(true);
    });

    it.each([
        ["another user", foreignDeviceId],
        ["another organisation", wrongOrganisation.ids.deviceIds[0]],
    ])("cannot remove a device of %s", async (_, deviceId) => {
        const validSessions = () => prisma.session.count({ where: { deviceId, valid: true } });
        const before = await validSessions();

        const { success } = await runServerActionTest(removeDevice({ deviceId }));

        expect(success).toBe(false);
        expect((await getDevice(deviceId)).valid).toBe(true);
        expect(await validSessions()).toBe(before);
    });

    it("cannot remove a device twice", async () => {
        await removeDevice({ deviceId: otherDeviceId });

        const { success } = await runServerActionTest(removeDevice({ deviceId: otherDeviceId }));

        expect(success).toBe(false);
        expect(await prisma.auditLog.count({ where: { userId: callerId, action: "REMOVE_DEVICE" } })).toBe(1);
    });
});
