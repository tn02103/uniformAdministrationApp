import { prisma } from "@/lib/db";
import { getIronSession } from "../../shared/ironSession";
import { TOTP } from "otpauth";
import { staticData } from "../../../../vitest/setup-dal-integration";
import { addTwoFactorApp, removeUnverifiedTwoFactorApp, verifyTwoFactorAuthApp } from "./addApp";

vi.mock("next/headers", () => ({
    headers: vi.fn(async () => ({ get: vi.fn().mockReturnValue(null) })),
}));
vi.mock("next/server", () => ({
    userAgent: vi.fn(() => ({})),
}));

const userId = staticData.ids.userIds[0];
const loadApp = (id: string) => prisma.twoFactorApp.findUnique({ where: { id }, omit: { secret: false } });
const currentCode = async (appId: string) => new TOTP({ secret: (await loadApp(appId))!.secret, digits: 6, period: 30 }).generate();

const addApp = async (appName: string) => {
    const result = await addTwoFactorApp({ appName });
    if (!("appId" in result)) throw new Error("app was not created");
    return result;
};

describe("add a TOTP app", () => {
    beforeEach(async () => {
        const session = await vi.mocked(getIronSession)();
        vi.mocked(getIronSession).mockResolvedValue({ ...session, deviceId: staticData.ids.deviceIds?.[0] ?? "device" } as never);
        await prisma.twoFactorApp.deleteMany({ where: { userId } });
        await prisma.user.update({ where: { id: userId }, data: { twoFAEnabled: false, default2FAMethod: null } });
    });

    afterAll(async () => {
        await prisma.twoFactorApp.deleteMany({ where: { userId } });
        await prisma.user.update({ where: { id: userId }, data: { twoFAEnabled: false, default2FAMethod: null } });
    });

    it("creates an unverified app and returns the otpauth url with its secret", async () => {
        const { appId, url } = await addApp("  Phone ");
        const app = await loadApp(appId);
        expect(app).toMatchObject({ userId, appName: "Phone", verifiedAt: null });
        expect(url).toMatch(/^otpauth:\/\/totp\//);
        expect(url).toContain(`secret=${app!.secret}`);
    });

    it("replaces an earlier unverified app", async () => {
        const first = await addApp("Phone");
        const second = await addApp("Phone");
        expect(await loadApp(first.appId)).toBeNull();
        expect(await loadApp(second.appId)).not.toBeNull();
    });

    it("rejects the name of a verified app, ignoring case", async () => {
        const { appId } = await addApp("Phone");
        await prisma.twoFactorApp.update({ where: { id: appId }, data: { verifiedAt: new Date() } });
        await expect(addTwoFactorApp({ appName: "PHONE" })).resolves.toMatchObject({ error: { formElement: "appName" } });
    });

    it("verifies the app with a correct code, enables MFA and makes the app the default", async () => {
        const { appId } = await addApp("Phone");
        await expect(verifyTwoFactorAuthApp({ appId, token: await currentCode(appId) })).resolves.toEqual({ success: true });
        expect((await loadApp(appId))!.verifiedAt).toBeInstanceOf(Date);
        await expect(prisma.user.findUnique({ where: { id: userId } }))
            .resolves.toMatchObject({ twoFAEnabled: true, default2FAMethod: appId });
    });

    it("rejects a wrong code and changes nothing", async () => {
        const { appId } = await addApp("Phone");
        const wrong = (await currentCode(appId)).replace(/./g, d => String((Number(d) + 5) % 10));
        await expect(verifyTwoFactorAuthApp({ appId, token: wrong })).resolves.toEqual({ success: false, error: "custom.auth.2fa.codeInvalid" });
        expect((await loadApp(appId))!.verifiedAt).toBeNull();
        await expect(prisma.user.findUnique({ where: { id: userId } })).resolves.toMatchObject({ twoFAEnabled: false });
    });

    it("rejects an app that is already verified or older than one hour", async () => {
        const { appId } = await addApp("Phone");
        const token = await currentCode(appId);
        await prisma.twoFactorApp.update({ where: { id: appId }, data: { createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) } });
        await expect(verifyTwoFactorAuthApp({ appId, token })).resolves.toEqual({ success: false, error: "custom.auth.2fa.verificationExpired" });
        await prisma.twoFactorApp.update({ where: { id: appId }, data: { verifiedAt: new Date() } });
        await expect(verifyTwoFactorAuthApp({ appId, token })).resolves.toEqual({ success: false, error: "custom.auth.2fa.appAlreadyVerified" });
    });

    it("removes only an unverified app", async () => {
        const { appId } = await addApp("Phone");
        await prisma.twoFactorApp.update({ where: { id: appId }, data: { verifiedAt: new Date() } });
        await expect(removeUnverifiedTwoFactorApp({ appId })).rejects.toThrow();
        await prisma.twoFactorApp.update({ where: { id: appId }, data: { verifiedAt: null } });
        await removeUnverifiedTwoFactorApp({ appId });
        expect(await loadApp(appId)).toBeNull();
    });
});
