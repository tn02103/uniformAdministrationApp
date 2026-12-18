import { Locator, Page } from "playwright/test";
import german from "../../../../../public/locales/de";

const t = german.admin.settings.twoFactorAuth;
const tCommon = german.common.actions;

export class TwoFactorAuthConfigComponent {

    readonly page: Page;

    readonly form: Locator;
    readonly rad_optional: Locator;
    readonly rad_administrators: Locator;
    readonly rad_required: Locator;
    readonly btn_save: Locator;
    readonly txt_success: Locator;

    constructor(page: Page) {
        this.page = page;

        this.form = page.getByRole('form', { name: t.header });
        this.rad_optional = this.form.getByRole('radio', { name: t.rules.optional.label, exact: true });
        this.rad_administrators = this.form.getByRole('radio', { name: t.rules.administrators.label, exact: true });
        this.rad_required = this.form.getByRole('radio', { name: t.rules.required.label, exact: true });
        this.btn_save = this.form.getByRole('button', { name: tCommon.save });
        this.txt_success = page.getByText(t.success);
    }
}
