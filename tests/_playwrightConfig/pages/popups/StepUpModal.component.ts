import { Locator, Page } from "playwright";
import german from "../../../../public/locales/de";

/** Dialog that asks for the TOTP code or password before a sensitive action (#824) */
export class StepUpModalComponent {
    readonly div_modal: Locator;
    readonly inp_credential: Locator;
    readonly btn_confirm: Locator;
    readonly btn_cancel: Locator;

    constructor(page: Page) {
        this.div_modal = page.getByTestId("div_stepUp");
        this.inp_credential = this.div_modal.locator('input[name="credential"]');
        this.btn_confirm = this.div_modal.getByRole("button", { name: german.modals.stepUp.confirm });
        this.btn_cancel = this.div_modal.getByRole("button", { name: german.common.actions.cancel });
    }

    async confirm(credential: string) {
        await this.inp_credential.fill(credential);
        await this.btn_confirm.click();
    }
}
