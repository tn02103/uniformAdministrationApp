import { expect, Locator, Page } from "playwright/test";

export class LoginPage {
    readonly page: Page;

    // password step
    readonly sel_organisation: Locator;
    readonly txt_identifier: Locator;
    readonly txt_password: Locator;

    // MFA step
    readonly sel_mfaMethod: Locator;
    readonly txt_code: Locator;
    readonly btn_resendCode: Locator;
    readonly btn_backToLogin: Locator;
    readonly alert_error: Locator;
    readonly alert_mfaInfo: Locator;

    readonly btn_login: Locator;

    constructor(page: Page) {
        this.page = page;

        this.sel_organisation = page.locator('select[name="organisationId"]');
        this.txt_identifier = page.locator('input[name="identifier"]');
        this.txt_password = page.locator('input[name="password"]');

        this.sel_mfaMethod = page.locator('select[name="method"]');
        this.txt_code = page.locator('input[name="code"]');
        this.btn_resendCode = page.getByTestId('btn_resend_code');
        this.btn_backToLogin = page.getByTestId('btn_back_to_login');
        this.alert_error = page.getByTestId('alert_login_error');
        this.alert_mfaInfo = page.getByTestId('alert_mfa_info');

        this.btn_login = page.getByTestId('btn_login');
    }

    /**
     * Fills and submits the password step.
     * Retries the fill: values set before React hydrated the form are reset by the hydration.
     */
    async submitPassword(organisationId: string, identifier: string, password: string) {
        await expect(async () => {
            await this.sel_organisation.selectOption(organisationId);
            await this.txt_identifier.fill(identifier);
            await this.txt_password.fill(password);
            await expect(this.sel_organisation).toHaveValue(organisationId, { timeout: 500 });
            await expect(this.txt_identifier).toHaveValue(identifier, { timeout: 500 });
        }).toPass();
        await this.btn_login.click();
    }
}
