import { prisma } from "@/lib/db";
import { createHash, randomInt } from "crypto";
import { Secret, TOTP } from "otpauth";
import { expect } from "playwright/test";
import german from "../../../public/locales/de";
import { LoginPage } from "../../_playwrightConfig/pages/login.page";
import { dataFixture } from "../../_playwrightConfig/setup";

type Fixture = { loginPage: LoginPage };

const test = dataFixture.extend<Fixture>({
    loginPage: ({ page }, use) => use(new LoginPage(page)),
});

const sha256Hash = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

const PASSWORD = process.env.TEST_USER_PASSWORD ?? "Test!234";
/** email MFA user */
const EMAIL_USER = "test1@test.com";
/** TOTP MFA user */
const TOTP_USER = "test2@test.com";

// own client IP: the wrong codes count against the per-IP login limit, which the local IP shares with all tests and earlier runs
test.use({ extraHTTPHeaders: { 'x-forwarded-for': `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}` } });

// staticData is requested so the worker's organisation exists before the login page lists the organisations
test.beforeEach(async ({ page, staticData }) => {
    expect(staticData.organisationId).toBeDefined();
    await page.goto(`/de/login`);
});

test.afterEach(async ({ staticData: { cleanup } }) => {
    await cleanup.user();
});

test.describe("Login with a second factor (#755)", () => {
    test("TOTP: the second step only asks for the code and completes the login", async ({ page, loginPage, staticData }) => {
        const userId = staticData.ids.userIds[2];
        const secret = new Secret({ size: 20 });
        const app = await prisma.twoFactorApp.create({
            data: { userId, appName: "Authenticator", secret: secret.base32, verifiedAt: new Date() },
        });
        await prisma.user.update({ where: { id: userId }, data: { twoFAEnabled: true, default2FAMethod: app.id } });

        await test.step("password step", async () => {
            await loginPage.submitPassword(staticData.organisationId, TOTP_USER, PASSWORD);
            await expect(loginPage.txt_code).toBeVisible();
            await expect(loginPage.txt_password).toBeHidden();
            await expect(loginPage.sel_mfaMethod).toHaveValue(app.id);
        });

        await test.step("MFA step", async () => {
            const code = new TOTP({ secret, digits: 6, period: 30 }).generate();
            await loginPage.txt_code.fill(code);
            await loginPage.btn_login.click();
            await expect(page).toHaveURL(/\/de\/(app|test\d+)\/cadet/);
        });

        await test.step("the code was consumed and the device created only now", async () => {
            const dbApp = await prisma.twoFactorApp.findUniqueOrThrow({ where: { id: app.id } });
            expect(dbApp.lastUsedStep).not.toBeNull();
            const challenges = await prisma.loginChallenge.findMany({ where: { userId } });
            expect(challenges).toHaveLength(1);
            expect(challenges[0].consumedAt).not.toBeNull();
        });
    });

    test("email: wrong code shows an error, the correct code completes the login", async ({ page, loginPage, staticData }) => {
        const userId = staticData.ids.userIds[3];
        await prisma.user.update({ where: { id: userId }, data: { twoFAEnabled: true } });
        const devicesBefore = await prisma.device.count({ where: { userId } });

        await test.step("password step", async () => {
            await loginPage.submitPassword(staticData.organisationId, EMAIL_USER, PASSWORD);
            await expect(loginPage.alert_mfaInfo).toHaveText(german.login.info.emailCodeSent);
            await expect(loginPage.btn_resendCode).toBeVisible();
            // no device before the login is complete
            await expect.poll(() => prisma.device.count({ where: { userId } })).toBe(devicesBefore);
        });

        // Only the hash of the email code is stored: the test replaces it with the hash of a known code
        const challenge = await prisma.loginChallenge.findFirstOrThrow({ where: { userId, consumedAt: null, burnedAt: null } });
        await prisma.loginChallenge.update({ where: { id: challenge.id }, data: { codeHash: sha256Hash("123456") } });

        await test.step("wrong code", async () => {
            await loginPage.txt_code.fill("654321");
            await loginPage.btn_login.click();
            await expect(loginPage.alert_error).toHaveText(german.login.error.wrongCode);
            await expect(loginPage.txt_code).toHaveValue("");
        });

        await test.step("correct code", async () => {
            await loginPage.txt_code.fill("123456");
            await loginPage.btn_login.click();
            await expect(page).toHaveURL(/\/de\/(app|test\d+)\/cadet/);
            await expect.poll(() => prisma.device.count({ where: { userId } })).toBe(devicesBefore + 1);
        });
    });

    test("email: an expired challenge sends the user back to the password step", async ({ loginPage, staticData }) => {
        const userId = staticData.ids.userIds[3];
        await prisma.user.update({ where: { id: userId }, data: { twoFAEnabled: true } });

        await loginPage.submitPassword(staticData.organisationId, EMAIL_USER, PASSWORD);
        await expect(loginPage.txt_code).toBeVisible();
        await prisma.loginChallenge.updateMany({ where: { userId }, data: { expiresAt: new Date(Date.now() - 1000) } });

        await loginPage.txt_code.fill("123456");
        await loginPage.btn_login.click();

        await expect(loginPage.alert_error).toHaveText(german.login.error.challengeClosed);
        await expect(loginPage.txt_password).toBeVisible();
        await expect(loginPage.txt_code).toBeHidden();
    });
});
