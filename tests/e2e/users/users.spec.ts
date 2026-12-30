import { prisma } from "@/lib/db";
import { expect } from "playwright/test";
import { UserAdministrationPage } from "../../_playwrightConfig/pages/admin/user/userAdministration.page";
import { adminTest, confirmStepUp, loginOnSecondDevice, managerTest, refreshFromDevice } from "../../_playwrightConfig/setup";
import { compareSync } from "bcrypt";
import german from "../../../public/locales/de";

type Fixture = {
    userPage: UserAdministrationPage;
};

const test = adminTest.extend<Fixture>({
    userPage: ({ page }, use) => use(new UserAdministrationPage(page)),
});

test.beforeEach(async ({ page, staticData }) => {
    await confirmStepUp(staticData.ids.userIds[0]);
    await page.goto('/de/app/admin/user');
});

test.afterEach(async ({ staticData: { cleanup } }) => {
    await cleanup.user();
});

managerTest('validate manager is not authorized', async ({ page }) => {
    await page.goto('/de/app/admin/user');
    await expect(page.getByTestId('div_403Page')).toBeVisible();
});

test.describe('User administration page', () => {

    test('table shows all users and offcanvas can be opened', async ({ userPage, staticData }) => {
        const users = await staticData.data.users();

        await expect(userPage.table).toBeVisible();

        await test.step('all users are listed in the table', async () => {
            for (const user of users) {
                await expect.soft(userPage.userRow(user.username)).toBeVisible();
            }
        });

        await test.step('clicking open shows the offcanvas for that user', async () => {
            const firstUser = users[0];
            await userPage.btn_openUser(firstUser.username).click();

            await expect(userPage.offcanvas).toBeVisible();
            await expect(userPage.oc_heading(firstUser.name)).toBeVisible();
        });
    });

    test('create user', async ({ userPage, staticData: { organisationId } }) => {
        const newUser = {
            name: 'New Test User',
            username: 'newtestuser',
            email: 'newtestuser@test.com',
        };

        await test.step('open create offcanvas', async () => {
            await userPage.btn_create.click();
            await expect(userPage.oc_heading_create).toBeVisible();
        });

        await test.step('fill form and submit', async () => {
            await userPage.oc_inp_name.fill(newUser.name);
            await userPage.oc_inp_username.fill(newUser.username);
            await userPage.oc_inp_email.fill(newUser.email);
            await userPage.oc_btn_create.click();
        });

        let tempPassword: string | null = null;
        const tempPasswordElement = userPage.messageModal.div_message.getByTestId("temp-password");

        await test.step('temp password modal appears with a password', async () => {
            await expect(userPage.messageModal.div_popup).toBeVisible();
            await expect(tempPasswordElement).toHaveText(/[a-zA-Z0-9]{4}-[a-zA-Z0-9]{6}/);
            tempPassword = await tempPasswordElement.textContent();
        });

        await test.step('close modal and new user appears in table', async () => {
            await userPage.messageModal.div_popup.getByTestId('btn_close').click();
            await expect(userPage.messageModal.div_popup).toBeHidden();
            await expect(userPage.userRow(newUser.username)).toBeVisible();
        });

        await test.step('validate db', async () => {
            const dbUser = await prisma.user.findFirst({
                where: { organisationId, username: newUser.username },
                omit: { password: false },
            });
            expect(dbUser).not.toBeNull();
            expect(dbUser).toMatchObject({
                name: newUser.name,
                email: newUser.email,
                active: true,
                changePasswordOnLogin: true,
            });
            expect(compareSync(tempPassword!, dbUser!.password)).toBe(true);
        });
    });

    // Not yet implemented. 
    test.fixme('delete user', async ({ userPage, staticData }) => {
        const users = await staticData.data.users();
        const targetUser = users[3]; // test1 - role Nutzer, non-admin

        await test.step('open offcanvas for user', async () => {
            await userPage.btn_openUser(targetUser.username).click();
            await expect(userPage.oc_heading(targetUser.name)).toBeVisible();
        });

        await test.step('click delete and confirm in danger dialog', async () => {
            await userPage.oc_btn_delete.click();
            await expect(userPage.dangerModal.div_popup).toBeVisible();
            await userPage.dangerModal.txt_confirmation.fill(targetUser.name);
            await userPage.dangerModal.btn_save.click();
        });

        await test.step('offcanvas closes and user is removed from table', async () => {
            await userPage.offcanvas.waitFor({ state: 'hidden' });
            await expect(userPage.userRow(targetUser.username)).toBeHidden();
        });

        await test.step('validate db', async () => {
            const dbUser = await prisma.user.findUnique({ where: { id: targetUser.id } });
            expect(dbUser).toBeNull();
        });
    });

    test('update user', async ({ userPage, staticData }) => {
        const users = await staticData.data.users();
        const targetUser = users[3]; // test1 - role Nutzer, non-admin
        const updatedName = 'Updated Test Name';

        await test.step('open offcanvas and enable editing', async () => {
            await userPage.btn_openUser(targetUser.username).click();
            await expect(userPage.oc_heading(targetUser.name)).toBeVisible();
            await userPage.oc_btn_edit.click();
        });

        await test.step('change name and save', async () => {
            await userPage.oc_inp_name.fill(updatedName);
            await userPage.oc_btn_save.click();
        });

        await test.step('offcanvas shows updated name after save', async () => {
            await userPage.oc_btn_save.waitFor({ state: 'hidden' });
            await expect(userPage.oc_heading(updatedName)).toBeVisible();
            await expect(userPage.oc_inp_name).toHaveValue(updatedName);
        });

        await test.step('validate db', async () => {
            const dbUser = await prisma.user.findUnique({ where: { id: targetUser.id } });
            expect(dbUser?.name).toBe(updatedName);
        });
    });

    test('username and email cannot be duplicated', async ({ userPage, staticData }) => {
        const users = await staticData.data.users();
        const existingUser = users[0]; // test4 - admin; used as the source of existing username/email
        const targetUser = users[3];  // test1 - Nutzer; used for update duplication tests

        await test.step('create: duplicate username is rejected', async () => {
            await userPage.btn_create.click();
            await userPage.oc_inp_name.fill('New User');
            await userPage.oc_inp_username.fill(existingUser.username);
            await userPage.oc_inp_email.fill('unique@example.com');
            await userPage.oc_btn_create.click();
            await expect(userPage.oc_err_username).toBeVisible();
            await userPage.oc_btn_cancel.click();
            await userPage.offcanvas.waitFor({ state: 'hidden' });
        });

        await test.step('create: duplicate email is rejected', async () => {
            await userPage.btn_create.click();
            await userPage.oc_inp_name.fill('New User');
            await userPage.oc_inp_username.fill('uniqueuser');
            await userPage.oc_inp_email.fill(existingUser.email);
            await userPage.oc_btn_create.click();
            await expect(userPage.oc_err_email).toBeVisible();
            await userPage.oc_btn_cancel.click();
            await userPage.offcanvas.waitFor({ state: 'hidden' });
        });

        await test.step('update: duplicate username is rejected', async () => {
            await userPage.btn_openUser(targetUser.username).click();
            await userPage.oc_btn_edit.click();
            await userPage.oc_inp_username.fill(existingUser.username);
            await userPage.oc_btn_save.click();
            await expect(userPage.oc_err_username).toBeVisible();
            // cancel to reset back to view mode, keeping offcanvas open for next step
            await userPage.oc_btn_cancel.click();
        });

        await test.step('update: duplicate email is rejected', async () => {
            // offcanvas is still open for targetUser in view mode after the previous cancel
            await userPage.oc_btn_edit.click();
            await userPage.oc_inp_email.fill(existingUser.email);
            await userPage.oc_btn_save.click();
            await expect(userPage.oc_err_email).toBeVisible();
        });
    });

    test('admin password reset shows temp password modal', async ({ userPage, staticData }) => {
        const users = await staticData.data.users();
        const targetUser = users[3]; // test1 - role Nutzer, non-admin

        await test.step('open offcanvas for user', async () => {
            await userPage.btn_openUser(targetUser.username).click();
            await expect(userPage.oc_heading(targetUser.name)).toBeVisible();
        });

        await test.step('click reset password and confirm', async () => {
            await userPage.oc_btn_resetPassword.click();
            // simpleYesNoModal confirm button
            await userPage.page.getByTestId('btn_save').click();
        });

        let tempPassword: string | null = null;
        const tempPasswordElement = userPage.messageModal.div_message.getByTestId("temp-password");

        await test.step('temp password modal appears with a password', async () => {
            await expect(userPage.messageModal.div_popup).toBeVisible();
            await expect(tempPasswordElement).toHaveText(/[a-zA-Z0-9]{4}-[a-zA-Z0-9]{6}/);
            tempPassword = await tempPasswordElement.textContent();
         });

        await test.step('close modal', async () => {
            await userPage.messageModal.div_popup.getByTestId('btn_close').click();
            await expect(userPage.messageModal.div_popup).toBeHidden();
        });

        await test.step('validate db: changePasswordOnLogin is set', async () => {
            const dbUser = await prisma.user.findUnique({ where: { id: targetUser.id }, omit: { password: false } });
            expect(dbUser?.changePasswordOnLogin).toBe(true);
            expect(compareSync(tempPassword!, dbUser!.password)).toBe(true);
        });
    });

    test('admin logs a user out on all devices', async ({ userPage, browser, baseURL, staticData }) => {
        const users = await staticData.data.users();
        const targetUser = users[1]; // test3 - Verwaltung
        const targetDevice = await loginOnSecondDevice(browser, baseURL, targetUser.email, staticData.organisationId);

        try {
            await test.step('target device can refresh before the action', async () => {
                expect(await refreshFromDevice(targetDevice, baseURL)).toBe(200);
            });

            await test.step('open offcanvas, click log out on all devices and confirm', async () => {
                await userPage.btn_openUser(targetUser.username).click();
                await expect(userPage.oc_heading(targetUser.name)).toBeVisible();
                await userPage.oc_btn_logoutEverywhere.click();
                await expect(userPage.messageModal.div_popup).toContainText(targetUser.name);
                await userPage.messageModal.btn_save.click();
                await expect(userPage.page.getByText(german.admin.user.success.loggedOutEverywhere)).toBeVisible();
            });

            await test.step('db: target user has no valid sessions or active refresh tokens, admin is unaffected', async () => {
                const [targetSessions, targetTokens, adminSessions, auditEntry] = await Promise.all([
                    prisma.session.count({ where: { userId: targetUser.id, valid: true } }),
                    prisma.refreshToken.count({ where: { userId: targetUser.id, status: 'active' } }),
                    prisma.session.count({ where: { userId: users[0].id, valid: true } }),
                    prisma.auditLog.findFirst({ where: { userId: targetUser.id, action: 'ADMIN_LOGOUT_ALL_DEVICES' } }),
                ]);
                expect(targetSessions).toBe(0);
                expect(targetTokens).toBe(0);
                expect(adminSessions).toBeGreaterThan(0);
                expect(auditEntry?.details).toContain(`Admin ${users[0].username}`);
            });

            await test.step('target device can no longer refresh', async () => {
                expect(await refreshFromDevice(targetDevice, baseURL)).toBe(401);
            });
        } finally {
            await targetDevice.close();
        }
    });

    test('log out on all devices is disabled with a hint for the own user', async ({ userPage, staticData }) => {
        const users = await staticData.data.users();
        await userPage.btn_openUser(users[0].username).click();
        await expect(userPage.oc_heading(users[0].name)).toBeVisible();

        await expect(userPage.oc_btn_logoutEverywhere).toBeDisabled();
        await userPage.offcanvas.getByTestId('div_logoutEverywhere_ownUser').hover();
        await expect(userPage.page.getByRole('tooltip')).toHaveText(german.admin.user.actions['logoutEverywhere.ownUser']);
    });
});
