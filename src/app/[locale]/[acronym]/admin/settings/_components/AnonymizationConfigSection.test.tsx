import { updateOrganisationAnonymizationConfig } from "@/dal";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { AnonymizationConfigSection } from "./AnonymizationConfigSection";

vi.mock("@/dal/organisation", () => ({
    updateOrganisationAnonymizationConfig: vi.fn(),
}));

vi.mock("next/navigation", () => ({
    useRouter: vi.fn(() => ({ refresh: vi.fn() })),
}));

const defaultConfig = {
    anonymizationMode: "MANUAL" as const,
    anonymizationDelayDays: null,
};

describe("<AnonymizationConfigSection />", () => {
    const user = userEvent.setup();

    beforeEach(() => {
        vi.mocked(updateOrganisationAnonymizationConfig).mockResolvedValue({
            resignationProcessEnabled: true,
            anonymizationMode: "MANUAL",
            anonymizationDelayDays: 0,
        });
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    it("renders the mode select and save button", () => {
        render(<AnonymizationConfigSection initialConfig={defaultConfig} />);
        expect(screen.getByRole("combobox", { name: /anonymizationMode/i })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /actions.save/i })).toBeInTheDocument();
    });

    it("save button is disabled when form is not dirty", () => {
        render(<AnonymizationConfigSection initialConfig={defaultConfig} />);
        expect(screen.getByRole("button", { name: /actions.save/i })).toBeDisabled();
    });

    it("save button is enabled after changing anonymizationMode", async () => {
        render(<AnonymizationConfigSection initialConfig={defaultConfig} />);
        await user.selectOptions(
            screen.getByRole("combobox", { name: /anonymizationMode/i }),
            "IMMEDIATELY"
        );
        expect(screen.getByRole("button", { name: /actions.save/i })).toBeEnabled();
    });

    it("does not show delay-days input when mode is MANUAL", () => {
        render(<AnonymizationConfigSection initialConfig={defaultConfig} />);
        expect(screen.queryByLabelText(/anonymizationDelayDays/i)).not.toBeInTheDocument();
    });

    it("shows delay-days input when mode is AFTER_DAYS", async () => {
        render(<AnonymizationConfigSection initialConfig={{ anonymizationMode: "AFTER_DAYS", anonymizationDelayDays: 3 }} />);
        expect(screen.getByRole("spinbutton", { name: /anonymizationDelayDays/i })).toBeInTheDocument();
    });

    it("shows delay-days input after switching to AFTER_DAYS", async () => {
        render(<AnonymizationConfigSection initialConfig={defaultConfig} />);
        await user.selectOptions(
            screen.getByRole("combobox", { name: /anonymizationMode/i }),
            "AFTER_DAYS"
        );
        expect(screen.getByRole("spinbutton", { name: /anonymizationDelayDays/i })).toBeInTheDocument();
    });

    it("hides delay-days input after switching away from AFTER_DAYS", async () => {
        render(<AnonymizationConfigSection initialConfig={{ anonymizationMode: "AFTER_DAYS", anonymizationDelayDays: 3 }} />);
        await user.selectOptions(
            screen.getByRole("combobox", { name: /anonymizationMode/i }),
            "MANUAL"
        );
        expect(screen.queryByRole("spinbutton", { name: /anonymizationDelayDays/i })).not.toBeInTheDocument();
    });

    describe("anonymization explanation", () => {
        const toggleName = /anonymization.explanation.toggle/i;

        it("renders the explanation collapsed by default", () => {
            render(<AnonymizationConfigSection initialConfig={defaultConfig} />);
            expect(screen.getByRole("button", { name: toggleName })).toHaveAttribute("aria-expanded", "false");
            expect(screen.queryByText("admin.settings.anonymization.explanation.description")).not.toBeInTheDocument();
        });

        it("shows the explanation including deletion note and all modes when expanded", async () => {
            render(<AnonymizationConfigSection initialConfig={defaultConfig} />);
            await user.click(screen.getByRole("button", { name: toggleName }));

            expect(screen.getByRole("button", { name: toggleName })).toHaveAttribute("aria-expanded", "true");
            expect(screen.getByText("admin.settings.anonymization.explanation.description")).toBeInTheDocument();
            expect(screen.getByText("admin.settings.anonymization.explanation.deletionNote")).toBeInTheDocument();
            expect(screen.getByText("admin.settings.anonymization.explanation.modesIntro")).toBeInTheDocument();
            expect(screen.getByText("admin.settings.anonymization.explanation.modes.MANUAL")).toBeInTheDocument();
            expect(screen.getByText("admin.settings.anonymization.explanation.modes.AFTER_DAYS")).toBeInTheDocument();
            expect(screen.getByText("admin.settings.anonymization.explanation.modes.IMMEDIATELY")).toBeInTheDocument();
        });

        it("hides the explanation again when toggled twice", async () => {
            render(<AnonymizationConfigSection initialConfig={defaultConfig} />);
            const toggle = screen.getByRole("button", { name: toggleName });
            await user.click(toggle);
            await user.click(toggle);

            expect(toggle).toHaveAttribute("aria-expanded", "false");
            await waitFor(() =>
                expect(screen.queryByText("admin.settings.anonymization.explanation.description")).not.toBeInTheDocument()
            );
        });

        it("does not mark the form dirty when toggling the explanation", async () => {
            render(<AnonymizationConfigSection initialConfig={defaultConfig} />);
            await user.click(screen.getByRole("button", { name: toggleName }));
            expect(screen.getByRole("button", { name: /actions.save/i })).toBeDisabled();
            expect(updateOrganisationAnonymizationConfig).not.toHaveBeenCalled();
        });
    });

    describe("onSubmit", () => {
        it("calls updateOrganisationAnonymizationConfig with correct args on submit", async () => {
            render(<AnonymizationConfigSection initialConfig={defaultConfig} />);
            await user.selectOptions(
                screen.getByRole("combobox", { name: /anonymizationMode/i }),
                "IMMEDIATELY"
            );
            await user.click(screen.getByRole("button", { name: /actions.save/i }));
            expect(updateOrganisationAnonymizationConfig).toHaveBeenCalledWith({
                anonymizationMode: "IMMEDIATELY",
                anonymizationDelayDays: undefined,
            });
        });
        it("provides anonymizationDelayDays when switching to AFTER_DAYS", async () => {
            render(<AnonymizationConfigSection initialConfig={defaultConfig} />);
            const modeSelect = screen.getByRole("combobox", { name: /anonymizationMode/i });
            const saveButton = screen.getByRole("button", { name: /actions.save/i });
            
            await user.selectOptions(
                modeSelect,
                "AFTER_DAYS"
            );
            const delayInput = screen.getByRole("spinbutton", { name: /anonymizationDelayDays/i });
            await user.clear(delayInput);
            await user.type(delayInput, "5");
            await user.click(saveButton);
            expect(updateOrganisationAnonymizationConfig).toHaveBeenCalledWith({
                anonymizationMode: "AFTER_DAYS",
                anonymizationDelayDays: 5,
            });
        });
        it("sets anonymizationDelayDays to undefined when switching from AFTER_DAYS to IMMEDIATELY", async () => {
            render(<AnonymizationConfigSection initialConfig={{ anonymizationMode: "AFTER_DAYS", anonymizationDelayDays: 5 }} />);
            await user.selectOptions(
                screen.getByRole("combobox", { name: /anonymizationMode/i }),
                "IMMEDIATELY"
            );
            await user.click(screen.getByRole("button", { name: /actions.save/i }));
            expect(updateOrganisationAnonymizationConfig).toHaveBeenCalledWith({
                anonymizationMode: "IMMEDIATELY",
                anonymizationDelayDays: undefined,
            });
        });
    });

    it("shows success toast and disables save button after successful submit", async () => {
        const { toast } = await import("react-toastify");
        render(<AnonymizationConfigSection initialConfig={defaultConfig} />);
        await user.selectOptions(
            screen.getByRole("combobox", { name: /anonymizationMode/i }),
            "IMMEDIATELY"
        );
        await user.click(screen.getByRole("button", { name: /actions.save/i }));
        expect(toast.success).toHaveBeenCalledTimes(1);
        expect(screen.getByRole("button", { name: /actions.save/i })).toBeDisabled();
    });

    it("shows error toast when submit fails", async () => {
        vi.mocked(updateOrganisationAnonymizationConfig).mockRejectedValue(new Error("fail"));
        const { toast } = await import("react-toastify");
        render(<AnonymizationConfigSection initialConfig={defaultConfig} />);
        await user.selectOptions(
            screen.getByRole("combobox", { name: /anonymizationMode/i }),
            "IMMEDIATELY"
        );
        await user.click(screen.getByRole("button", { name: /actions.save/i }));
        expect(toast.error).toHaveBeenCalledTimes(1);
    });
});
