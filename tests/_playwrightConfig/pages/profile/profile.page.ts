import { Locator, Page } from "playwright";
import { ChangePasswordModalComponent } from "./ChangePasswordModal.component";
import { MfaSectionComponent } from "./MfaSection.component";
import { MessagePopupComponent } from "../popups/MessagePopup.component";

export class ProfilePage {

    readonly page: Page;
    readonly changePasswordModal: ChangePasswordModalComponent;
    readonly mfaSection: MfaSectionComponent;
    readonly messageModal: MessagePopupComponent;

    // Account info section
    readonly div_accountInfo: Locator;
    // Devices section
    readonly div_devicesSection: Locator;
    readonly btn_logoutOthers: Locator;

    constructor(page: Page) {
        this.page = page;
        this.changePasswordModal = new ChangePasswordModalComponent(page);
        this.mfaSection = new MfaSectionComponent(page);
        this.messageModal = new MessagePopupComponent(page);

        this.div_accountInfo = page.getByTestId('section-accountInfo');
        this.div_devicesSection = page.getByTestId('section-devices');
        this.btn_logoutOthers = this.div_devicesSection.getByTestId('btn_logoutOthers');
    }

    async goto(index: number) {
        await this.page.goto(`/de/test${index}/profile`);
    }

    /** List entry of a device in the devices section */
    device(deviceId: string): Locator {
        return this.div_devicesSection.getByTestId(`device_${deviceId}`);
    }

    async openChangePasswordModal() {
        // Before the modal opens there is exactly one "Passwort ändern" button on the page
        await this.page.getByRole('button', { name: 'Passwort ändern' }).click();
        await this.changePasswordModal.div_modal.waitFor({ state: 'visible' });
    }
}
