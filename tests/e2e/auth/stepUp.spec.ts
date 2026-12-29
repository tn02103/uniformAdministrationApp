import { prisma } from "@/lib/db";
import { Secret, TOTP } from "otpauth";
import { expect } from "playwright/test";
import german from "../../../public/locales/de";
import { UserAdministrationPage } from "../../_playwrightConfig/pages/admin/user/userAdministration.page";
import { StepUpModalComponent } from "../../_playwrightConfig/pages/popups/StepUpModal.component";
import { ProfilePage } from "../../_playwrightConfig/pages/profile/profile.page";
import { adminTest } from "../../_playwrightConfig/setup";

type Fixture = { stepUp: StepUpModalComponent };

const test = adminTest.extend<Fixture>({
    stepUp: ({ page }, use) => use(new StepUpModalComponent(page)),
});
const password = process.env.TEST_USER_PASSWORD ?? "Test!234";

test.afterEach(async ({ staticData: { cleanup, ids } }) => {
    await prisma.twoFactorApp.deleteMany({ where: { userId: ids.userIds[0] } });
    await cleanup.user();
});

test("admin action: password confirmation keeps the form input and is asked only once", async ({ page, stepUp, staticData: { organisationId } }) => {
    const userPage = new UserAdministrationPage(page);
    const createUser = async (username: string) => {
        await userPage.btn_create.click();
        await userPage.oc_inp_name.fill("Step Up");
        await userPage.oc_inp_username.fill(username);
        await userPage.oc_inp_email.fill(`${username}@test.com`);
        await userPage.oc_btn_create.click();
    };
    const countUsers = () => prisma.user.count({ where: { organisationId, name: "Step Up" } });
    await page.goto("/de/app/admin/user");

    await test.step("cancel: nothing is created, the form stays filled", async () => {
        await createUser("stepup1");
        await expect(stepUp.div_modal).toBeVisible();
        await stepUp.btn_cancel.click();

        await expect(stepUp.div_modal).toBeHidden();
        await expect(userPage.oc_inp_username).toHaveValue("stepup1");
        expect(await countUsers()).toBe(0);
    });

    await test.step("wrong password: error in the dialog, nothing is created", async () => {
        await userPage.oc_btn_create.click();
        await stepUp.confirm("wrong-password");
        await expect(stepUp.div_modal).toContainText(german.common.error.custom.auth.stepUp.passwordInvalid);
        expect(await countUsers()).toBe(0);
    });

    await test.step("correct password: the user is created without a second submit", async () => {
        await stepUp.confirm(password);
        await expect(userPage.messageModal.div_message.getByTestId("temp-password")).toBeVisible();
        await userPage.messageModal.div_popup.getByTestId("btn_close").click();
        expect(await countUsers()).toBe(1);
    });

    await test.step("the next action does not ask again", async () => {
        await createUser("stepup2");
        await expect(userPage.messageModal.div_message.getByTestId("temp-password")).toBeVisible();
        expect(await countUsers()).toBe(2);
    });
});

test("user action: removing the TOTP app needs a code of that app", async ({ page, stepUp, staticData: { ids, index } }) => {
    const secret = new Secret({ size: 20 }).base32;
    await prisma.twoFactorApp.create({
        data: { userId: ids.userIds[0], appName: "Step-up app", secret, verifiedAt: new Date() },
    });
    const profilePage = new ProfilePage(page);
    await profilePage.goto(index);

    await profilePage.mfaSection.appDeleteButton("Step-up app").click();
    await profilePage.mfaSection.btn_warningConfirm.click();
    await expect(stepUp.div_modal).toContainText(german.modals.stepUp.totp.message);
    expect(await prisma.twoFactorApp.count({ where: { userId: ids.userIds[0] } })).toBe(1);

    await stepUp.confirm(new TOTP({ secret, digits: 6, period: 30 }).generate());
    await expect(profilePage.mfaSection.txt_noApps).toBeVisible();
    expect(await prisma.twoFactorApp.count({ where: { userId: ids.userIds[0] } })).toBe(0);
});
