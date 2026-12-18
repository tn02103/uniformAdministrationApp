import { updateOrganisationMfaConfig } from "@/dal";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { TwoFactorAuthConfigSection } from "./TwoFactorAuthConfigSection";

vi.mock("@/dal/organisation", () => ({
    updateOrganisationMfaConfig: vi.fn(),
}));

vi.mock("next/navigation", () => ({
    useRouter: vi.fn(() => ({ refresh: vi.fn() })),
}));

describe("<TwoFactorAuthConfigSection />", () => {
    const user = userEvent.setup();

    beforeEach(() => {
        vi.mocked(updateOrganisationMfaConfig).mockResolvedValue({ twoFactorAuthRule: "required" });
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    it("renders one radio per rule with the current rule checked", () => {
        render(<TwoFactorAuthConfigSection initialConfig={{ twoFactorAuthRule: "administrators" }} />);
        expect(screen.getAllByRole("radio")).toHaveLength(3);
        expect(screen.getByRole("radio", { name: /rules.administrators.label/i })).toBeChecked();
    });

    it("save button is disabled until the rule is changed", async () => {
        render(<TwoFactorAuthConfigSection initialConfig={{ twoFactorAuthRule: "optional" }} />);
        const saveButton = screen.getByRole("button", { name: /actions.save/i });
        expect(saveButton).toBeDisabled();

        await user.click(screen.getByRole("radio", { name: /rules.required.label/i }));
        expect(saveButton).toBeEnabled();
    });

    it("submits the selected rule, shows a success toast and resets the dirty state", async () => {
        const { toast } = await import("react-toastify");
        render(<TwoFactorAuthConfigSection initialConfig={{ twoFactorAuthRule: "optional" }} />);

        await user.click(screen.getByRole("radio", { name: /rules.required.label/i }));
        await user.click(screen.getByRole("button", { name: /actions.save/i }));

        await waitFor(() => expect(updateOrganisationMfaConfig).toHaveBeenCalledWith({ twoFactorAuthRule: "required" }));
        expect(toast.success).toHaveBeenCalledTimes(1);
        expect(screen.getByRole("button", { name: /actions.save/i })).toBeDisabled();
    });

    it("shows an error toast when saving fails", async () => {
        vi.mocked(updateOrganisationMfaConfig).mockRejectedValue(new Error("fail"));
        const { toast } = await import("react-toastify");
        render(<TwoFactorAuthConfigSection initialConfig={{ twoFactorAuthRule: "optional" }} />);

        await user.click(screen.getByRole("radio", { name: /rules.required.label/i }));
        await user.click(screen.getByRole("button", { name: /actions.save/i }));

        await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
        expect(toast.success).not.toHaveBeenCalled();
    });
});
