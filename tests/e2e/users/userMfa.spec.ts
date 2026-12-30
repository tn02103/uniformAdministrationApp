import { prisma } from "@/lib/db";
import { expect } from "playwright/test";
import german from "../../../public/locales/de";
import { assignUniqueEmail, extractCode, MailpitClient } from "../../_playwrightConfig/helpers/mailpitClient";
import { UserAdministrationPage } from "../../_playwrightConfig/pages/admin/user/userAdministration.page";
import { StepUpModalComponent } from "../../_playwrightConfig/pages/popups/StepUpModal.component";
import { LoginPage } from "../../_playwrightConfig/pages/login.page";
import { adminTest, loginOnSecondDevice, refreshFromDevice } from "../../_playwrightConfig/setup";

type Fixture = { userPage: UserAdministrationPage; stepUp: StepUpModalComponent; mailpit: MailpitClient };

const test = adminTest.extend<Fixture>({
    userPage: ({ page }, use) => use(new UserAdministrationPage(page)),
    stepUp: ({ page }, use) => use(new StepUpModalComponent(page)),
    mailpit: ({ }, use) => use(new MailpitClient()),
});

const t = german.admin.user.mfa;
const password = process.env.TEST_USER_PASSWORD ?? "Test!234";

test.afterEach(async ({ staticData: { cleanup } }) => {
    await cleanup.user();
});

test("admin removes a lost TOTP app: the user is logged out, notified and can log in with email (#501)", async ({ userPage, stepUp, browser, baseURL, staticData, mailpit }) => {
    const users = await staticData.data.users();
    const targetUser = users[1]; // test3 - Verwaltung
    const email = await assignUniqueEmail(targetUser.id);
    // Log in before MFA is enabled: this is the session of the lost device
    const lostDevice = await loginOnSecondDevice(browser, baseURL, email, staticData.organisationId);

    try {
        const app = await prisma.twoFactorApp.create({
            data: { userId: targetUser.id, appName: "Lost phone", secret: "JBSWY3DPEHPK3PXP", verifiedAt: new Date() },
        });
        await prisma.user.update({ where: { id: targetUser.id }, data: { twoFAEnabled: true, default2FAMethod: app.id } });
        const lostDevicePage = await lostDevice.newPage();
        await lostDevicePage.goto("/de/app/profile");
        await expect(lostDevicePage.getByTestId("section-mfa")).toBeVisible();

        await test.step("the admin sees the MFA configuration", async () => {
            await userPage.page.goto("/de/app/admin/user");
            await userPage.btn_openUser(targetUser.username).click();
            await expect(userPage.oc_badge_mfaState).toHaveText(t.active);
            await expect(userPage.oc_txt_defaultMfaMethod).toHaveText("Lost phone");
            await expect(userPage.oc_div_mfaApp(app.id)).toContainText(t.verified);
        });

        const requestRemoval = async () => {
            await userPage.oc_btn_removeMfaApp(app.id).click();
            await expect(userPage.messageModal.div_popup).toContainText("Lost phone");
            await userPage.messageModal.btn_save.click();
            await expect(stepUp.div_modal).toBeVisible();
        };

        await test.step("the admin cancels the step-up: the app stays", async () => {
            await requestRemoval();
            await stepUp.btn_cancel.click();
            await expect(stepUp.div_modal).toBeHidden();
            await expect(userPage.oc_btn_removeMfaApp(app.id)).toBeEnabled();
            expect(await prisma.twoFactorApp.count({ where: { id: app.id } })).toBe(1);
        });

        await test.step("the admin confirms with the password and removes the app", async () => {
            await requestRemoval();
            await stepUp.confirm(password);
            await expect(userPage.page.getByText(t.success.appRemoved)).toBeVisible();
            await expect(userPage.oc_div_mfaApp(app.id)).toBeHidden();
            await expect(userPage.oc_txt_defaultMfaMethod).toHaveText(t.email);
        });

        await test.step("the lost device is logged out", async () => {
            expect(await refreshFromDevice(lostDevice, baseURL)).toBe(401);
            await lostDevicePage.goto("/de/app/profile");
            await expect(lostDevicePage).toHaveURL(/\/login/);
        });

        await test.step("the user is notified", async () => {
            const message = await mailpit.waitForMessage({ to: email, subject: german.emails.mfaAppRemovedByAdmin.subject });
            expect(message.HTML).toContain("Lost phone");
            expect(message.HTML).toContain(users[0].name);
        });

        await test.step("the user can log in with email as second factor", async () => {
            const loginPage = new LoginPage(lostDevicePage);
            await lostDevicePage.goto("/de/login");
            await loginPage.submitPassword(staticData.organisationId, email, password);
            await expect(loginPage.txt_code).toBeVisible();
            const message = await mailpit.waitForMessage({ to: email, subject: german.emails.emailToken.subject });
            await loginPage.txt_code.fill(extractCode(message));
            await loginPage.btn_login.click();
            await expect(lostDevicePage).toHaveURL(/\/de\/(app|test\d+)\/cadet/);
        });
    } finally {
        await lostDevice.close();
    }
});

test("the MFA section is hidden for the admin's own user (#501)", async ({ userPage, staticData }) => {
    const users = await staticData.data.users();
    await userPage.page.goto("/de/app/admin/user");
    await userPage.btn_openUser(users[0].username).click();
    await expect(userPage.oc_heading(users[0].name)).toBeVisible();
    await expect(userPage.oc_section_mfa).toBeHidden();
});
