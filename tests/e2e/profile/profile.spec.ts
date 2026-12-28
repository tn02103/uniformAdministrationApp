import { prisma } from "@/lib/db";
import { expect } from "playwright/test";
import german from "../../../public/locales/de";
import { ProfilePage } from "../../_playwrightConfig/pages/profile/profile.page";
import { adminTest, loginOnSecondDevice, refreshFromDevice } from "../../_playwrightConfig/setup";

type Fixture = { profilePage: ProfilePage };

const test = adminTest.extend<Fixture>({
    profilePage: ({ page }, use) => use(new ProfilePage(page)),
});

test.beforeEach(async ({ page, staticData: { index } }) => {
    await page.goto(`/de/test${index}/profile`);
});

test.afterEach(async ({ staticData: { cleanup } }) => {
    await cleanup.user();
});

test("shows all sections with correct account info and devices", async ({ profilePage, staticData }) => {
    const users = await staticData.data.users();
    const adminUser = users[0];

    await expect(profilePage.div_accountInfo).toBeVisible();
    await expect(profilePage.div_accountInfo).toContainText(adminUser.name);
    await expect(profilePage.div_accountInfo).toContainText(adminUser.username);
    await expect(profilePage.div_accountInfo).toContainText(`Testautomatisation-${staticData.index}`);

    await expect(profilePage.mfaSection.div_section).toBeVisible();

    await expect(profilePage.div_devicesSection).toBeVisible();
    await expect(profilePage.div_devicesSection).toContainText("Admin Desktop Chrome");
    await expect(profilePage.div_devicesSection).toContainText("Admin Mobile Safari");
});

test.describe("MFA actions", () => {
    test("enable MFA: updates DB and shows disable toggle", async ({ profilePage, staticData: { ids } }) => {
        await profilePage.mfaSection.btn_toggle.click();

        // Wait for the UI to reflect the change before querying the DB
        await expect(profilePage.mfaSection.btn_toggle).toContainText(german.profile.twoFactor.disableToggle);
        const user = await prisma.user.findUnique({
            where: { id: ids.userIds[0] },
            select: { twoFAEnabled: true },
        });
        expect(user?.twoFAEnabled).toBe(true);
    });

    test("disable MFA: confirm warning → updates DB and shows enable toggle", async ({ profilePage, staticData: { ids } }) => {
        await prisma.user.update({
            where: { id: ids.userIds[0] },
            data: { twoFAEnabled: true },
        });
        await profilePage.page.reload();

        await profilePage.mfaSection.btn_toggle.click();
        await profilePage.mfaSection.btn_warningConfirm.click();

        // Wait for the UI to reflect the change before querying the DB
        await expect(profilePage.mfaSection.btn_toggle).toContainText(german.profile.twoFactor.enableToggle);
        const user = await prisma.user.findUnique({
            where: { id: ids.userIds[0] },
            select: { twoFAEnabled: true },
        });
        expect(user?.twoFAEnabled).toBe(false);
    });

    test("remove TOTP app: confirm warning → app deleted from DB and empty-state shown", async ({ profilePage, staticData: { ids } }) => {
        const app = await prisma.twoFactorApp.create({
            data: {
                userId: ids.userIds[0],
                appName: "Test App",
                secret: "TESTSECRETABCDEFGH",
                verifiedAt: new Date(),
            },
        });

        try {
            await profilePage.page.reload();

            await profilePage.mfaSection.appDeleteButton("Test App").click();
            await profilePage.mfaSection.btn_warningConfirm.click();

            // Wait for the UI to reflect deletion before querying the DB
            await expect(profilePage.mfaSection.txt_noApps).toBeVisible();
            const deleted = await prisma.twoFactorApp.findUnique({ where: { id: app.id } });
            expect(deleted).toBeNull();
        } finally {
            // Guard: ensure no leftover apps block cleanup.user() (ON DELETE RESTRICT)
            await prisma.twoFactorApp.deleteMany({ where: { userId: ids.userIds[0] } });
        }
    });

    test("change default MFA method: updates DB", async ({ profilePage, staticData: { ids } }) => {
        const app = await prisma.twoFactorApp.create({
            data: {
                userId: ids.userIds[0],
                appName: "My TOTP App",
                secret: "TESTSECRETABCDEFGH",
                verifiedAt: new Date(),
            },
        });
        await prisma.user.update({
            where: { id: ids.userIds[0] },
            data: { twoFAEnabled: true, default2FAMethod: "email" },
        });

        try {
            await profilePage.page.reload();

            await profilePage.mfaSection.sel_defaultMethod.selectOption(app.id);
            // wait for server action to complete and write to DB
            await expect(profilePage.page.locator('.Toastify__toast--success')).toBeVisible();

            const user = await prisma.user.findUnique({
                where: { id: ids.userIds[0] },
                select: { default2FAMethod: true },
            });
            expect(user?.default2FAMethod).toBe(app.id);
        } finally {
            await prisma.twoFactorApp.deleteMany({ where: { userId: ids.userIds[0] } });
        }
    });
});

test.describe("MFA backend enforcement", () => {
    test("toggle button is hidden when org rule is 'required'", async ({ profilePage, staticData: { index, organisationId } }) => {
        await prisma.organisationConfiguration.update({
            where: { organisationId },
            data: { twoFactorAuthRule: "required" },
        });
        try {
            await profilePage.page.goto(`/de/test${index}/profile`);
            await expect(profilePage.mfaSection.btn_toggle).toBeHidden();
        } finally {
            await prisma.organisationConfiguration.update({
                where: { organisationId },
                data: { twoFactorAuthRule: "optional" },
            });
        }
    });
});

test.describe("Log out from all other devices", () => {
    // The afterEach cleanup restores the seeded sessions, and the page fixture logs the admin in again for every test.
    test("cancel keeps all sessions", async ({ profilePage, staticData: { ids } }) => {
        await profilePage.btn_logoutOthers.click();
        await expect(profilePage.messageModal.div_popup).toContainText(german.profile.devices.logoutOthersConfirm.message);
        await profilePage.messageModal.btn_cancel.click();

        await expect(profilePage.messageModal.div_popup).toBeHidden();
        expect(await prisma.session.count({ where: { userId: ids.userIds[0], valid: true } })).toBeGreaterThan(1);
    });

    test("confirm logs out every other device and keeps this one logged in", async ({ profilePage, page, browser, baseURL, staticData: { ids, index, organisationId } }) => {
        const otherDevice = await loginOnSecondDevice(browser, baseURL, "test4@test.com", organisationId);
        try {
            await test.step("other device can refresh before the logout", async () => {
                expect(await refreshFromDevice(otherDevice, baseURL)).toBe(200);
            });

            await test.step("confirm the logout", async () => {
                await profilePage.btn_logoutOthers.click();
                await profilePage.messageModal.btn_save.click();
                await expect(page.getByText(german.profile.devices.logoutOthersSuccess)).toBeVisible();
            });

            await test.step("this device stays logged in and can still refresh", async () => {
                await profilePage.goto(index);
                await expect(page).toHaveURL(/\/profile$/);
                await expect(profilePage.div_devicesSection).toBeVisible();
                expect(await refreshFromDevice(page.context(), baseURL)).toBe(200);
            });

            await test.step("db: only the current session is still valid", async () => {
                const [validSessions, auditEntries] = await Promise.all([
                    prisma.session.findMany({ where: { userId: ids.userIds[0], valid: true } }),
                    prisma.auditLog.count({ where: { userId: ids.userIds[0], action: "LOGOUT_OTHER_DEVICES" } }),
                ]);
                expect(validSessions).toHaveLength(1);
                expect(ids.sessionIds).not.toContain(validSessions[0].id); // the fixture's login, not a seeded session
                expect(auditEntries).toBe(1);
            });

            await test.step("other device can no longer refresh", async () => {
                expect(await refreshFromDevice(otherDevice, baseURL)).toBe(401);
            });
        } finally {
            await otherDevice.close();
        }
    });
});

test.describe("Device management", () => {
    test("shows the current device and renames a device", async ({ profilePage, page, staticData: { ids } }) => {
        const device = profilePage.device(ids.deviceIds[1]);
        await expect(device).toContainText("192.168.1.150");
        await expect(device.getByText(german.profile.devices.currentDevice)).toBeHidden();
        await expect(profilePage.div_devicesSection.getByText(german.profile.devices.currentDevice)).toHaveCount(1);

        await device.getByTestId("btn_edit").click();
        await device.getByRole("textbox").fill("Diensthandy");
        await device.getByRole("button", { name: "save changes" }).click();
        await expect(device).toContainText("Diensthandy");

        await page.reload();
        await expect(device).toContainText("Diensthandy");
    });

    test("removing a device logs it out and keeps this one logged in", async ({ profilePage, page, browser, baseURL, staticData: { ids, index, organisationId } }) => {
        const otherDevice = await loginOnSecondDevice(browser, baseURL, "test4@test.com", organisationId);
        try {
            const { deviceId } = await prisma.session.findFirstOrThrow({
                where: { userId: ids.userIds[0], valid: true },
                orderBy: { lastLoginAt: "desc" },
            });
            const device = profilePage.device(deviceId);
            await page.reload();

            await device.getByRole("button", { name: german.common.actions.delete }).click();
            await expect(profilePage.messageModal.div_popup).toBeVisible();
            await profilePage.messageModal.btn_save.click();
            await expect(page.getByText(german.profile.devices.removeSuccess)).toBeVisible();
            await expect(device).toContainText(german.profile.devices.inactive);

            // its access token has not expired yet: the session check has to log it out
            const otherPage = await otherDevice.newPage();
            await otherPage.goto(`${baseURL}/de/test${index}/profile`);
            await expect(otherPage).toHaveURL(/\/login/);
            expect(await refreshFromDevice(otherDevice, baseURL)).toBe(401);

            await profilePage.goto(index);
            await expect(page).toHaveURL(/\/profile$/);
            expect(await refreshFromDevice(page.context(), baseURL)).toBe(200);
        } finally {
            await otherDevice.close();
        }
    });
});
