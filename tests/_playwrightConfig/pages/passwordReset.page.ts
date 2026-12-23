import { expect, Locator, Page } from "playwright/test";

/** /[locale]/forgot-password */
export class ForgotPasswordPage {
    readonly page: Page;

    readonly sel_organisation: Locator;
    readonly txt_email: Locator;
    readonly btn_submit: Locator;
    readonly div_success: Locator;
    readonly div_error: Locator;

    constructor(page: Page) {
        this.page = page;

        this.sel_organisation = page.locator('select[name="organisationId"]');
        this.txt_email = page.locator('input[name="email"]');
        this.btn_submit = page.getByTestId('btn_submit');
        this.div_success = page.getByTestId('success-message');
        this.div_error = page.getByTestId('error-message');
    }

    /**
     * Fills and submits the form.
     * Retries the fill: values set before React hydrated the form are reset by the hydration.
     */
    async requestReset(organisationId: string, email: string) {
        await expect(async () => {
            await this.sel_organisation.selectOption(organisationId);
            await this.txt_email.fill(email);
            await expect(this.sel_organisation).toHaveValue(organisationId, { timeout: 500 });
            await expect(this.txt_email).toHaveValue(email, { timeout: 500 });
        }).toPass();
        await this.btn_submit.click();
    }
}

/** /[locale]/reset-password?token=… */
export class ResetPasswordPage {
    readonly page: Page;

    readonly txt_newPassword: Locator;
    readonly txt_confirmPassword: Locator;
    readonly btn_submit: Locator;
    readonly div_success: Locator;
    readonly div_error: Locator;

    constructor(page: Page) {
        this.page = page;

        this.txt_newPassword = page.locator('input[name="newPassword"]');
        this.txt_confirmPassword = page.locator('input[name="confirmPassword"]');
        this.btn_submit = page.getByTestId('btn_submit');
        this.div_success = page.getByTestId('success-message');
        this.div_error = page.getByTestId('error-message');
    }

    /** Fills and submits the form, retrying the fill for the same hydration reason as above. */
    async setPassword(password: string) {
        await expect(async () => {
            await this.txt_newPassword.fill(password);
            await this.txt_confirmPassword.fill(password);
            await expect(this.txt_newPassword).toHaveValue(password, { timeout: 500 });
            await expect(this.txt_confirmPassword).toHaveValue(password, { timeout: 500 });
        }).toPass();
        await this.btn_submit.click();
    }
}
