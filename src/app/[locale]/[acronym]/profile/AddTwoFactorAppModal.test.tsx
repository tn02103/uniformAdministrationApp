import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { addTwoFactorApp, removeUnverifiedTwoFactorApp } from "@/dal/auth";
import { AddTwoFactorAppModal } from "./AddTwoFactorAppModal";

vi.mock("@/dal/auth", () => ({
    addTwoFactorApp: vi.fn(),
    removeUnverifiedTwoFactorApp: vi.fn(),
    verifyTwoFactorAuthApp: vi.fn(),
}));
vi.mock("qrcode.react", () => ({ QRCodeCanvas: () => null }));

describe("AddTwoFactorAppModal", () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(addTwoFactorApp).mockResolvedValue({ appId: "app-1", url: "otpauth://totp/test" });
        vi.mocked(removeUnverifiedTwoFactorApp).mockResolvedValue(undefined as never);
    });

    // Bug: before the app was created, cancelling did nothing and the dialog could not be closed
    it.each(["common.actions.cancel", "Close"])("closes in the name step with '%s' without calling the server", async (button) => {
        render(<AddTwoFactorAppModal onClose={onClose} />);

        await user.click(screen.getByRole("button", { name: button }));

        expect(onClose).toHaveBeenCalledOnce();
        expect(removeUnverifiedTwoFactorApp).not.toHaveBeenCalled();
    });

    it("removes the unverified app when cancelling after the name step", async () => {
        render(<AddTwoFactorAppModal onClose={onClose} />);
        await user.type(screen.getByRole("textbox"), "My App");
        await user.click(screen.getByRole("button", { name: "common.actions.nextStep" }));
        await screen.findByText("profile.twoFactor.addApp.scan.message");

        await user.click(screen.getByRole("button", { name: "common.actions.cancel" }));

        await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
        expect(removeUnverifiedTwoFactorApp).toHaveBeenCalledWith({ appId: "app-1" });
    });
});
