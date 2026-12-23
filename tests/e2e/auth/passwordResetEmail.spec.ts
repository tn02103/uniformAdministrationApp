import { randomInt } from "crypto";
import { expect } from "playwright/test";
import german from "../../../public/locales/de";
import { assignUniqueEmail, extractLink, MailpitClient } from "../../_playwrightConfig/helpers/mailpitClient";
import { LoginPage } from "../../_playwrightConfig/pages/login.page";
import { ForgotPasswordPage, ResetPasswordPage } from "../../_playwrightConfig/pages/passwordReset.page";
import { dataFixture } from "../../_playwrightConfig/setup";

type Fixture = {
    mailpit: MailpitClient;
    forgotPasswordPage: ForgotPasswordPage;
    resetPasswordPage: ResetPasswordPage;
    loginPage: LoginPage;
};

const test = dataFixture.extend<Fixture>({
    mailpit: ({ }, use) => use(new MailpitClient()),
    forgotPasswordPage: ({ page }, use) => use(new ForgotPasswordPage(page)),
    resetPasswordPage: ({ page }, use) => use(new ResetPasswordPage(page)),
    loginPage: ({ page }, use) => use(new LoginPage(page)),
});

// Reset requests and reset page loads are rate limited per IP: an own IP per worker keeps
// retries and local reruns from running into the limit of the shared local IP.
test.use({ extraHTTPHeaders: { 'x-forwarded-for': `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}` } });

test.afterEach(async ({ staticData: { cleanup } }) => {
    await cleanup.user();
});

test("password reset: the link in the email lets the user set a new password", async ({ page, baseURL, staticData, mailpit, forgotPasswordPage, resetPasswordPage, loginPage }) => {
    const NEW_PASSWORD = "ResetPassword1!";
    const email = await assignUniqueEmail(staticData.ids.userIds[0]);
    let resetLink = "";

    await test.step("request the reset", async () => {
        await page.goto("/de/forgot-password");
        await forgotPasswordPage.requestReset(staticData.organisationId, email);
        await expect(forgotPasswordPage.div_success).toBeVisible();
    });

    await test.step("the email contains a reset link to this app", async () => {
        const message = await mailpit.waitForMessage({ to: email, subject: german.emails.passwordReset.subject });
        resetLink = extractLink(message, /\/reset-password\?token=/);
        expect(resetLink.startsWith(`${baseURL}/de/reset-password?token=`)).toBeTruthy();
    });

    await test.step("set a new password with the link", async () => {
        await page.goto(resetLink);
        await resetPasswordPage.setPassword(NEW_PASSWORD);
        await expect(resetPasswordPage.div_success).toBeVisible();
    });

    await test.step("log in with the new password", async () => {
        await page.goto("/de/login");
        await loginPage.submitPassword(staticData.organisationId, email, NEW_PASSWORD);
        await expect(page).toHaveURL(/\/de\/(app|test\d+)\/cadet/);
    });
});
