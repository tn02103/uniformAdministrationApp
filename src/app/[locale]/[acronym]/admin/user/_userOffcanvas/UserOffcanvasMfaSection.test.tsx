import { useModal } from "@/components/modals/modalProvider";
import { adminRemoveMfaApp } from "@/dal/auth";
import { useUserMfaApps } from "@/dataFetcher/user";
import { StepUpCancelledError } from "@/lib/stepUpCancelled";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "react-toastify";
import { UserOffcanvasMfaSection } from "./UserOffcanvasMfaSection";

vi.mock("@/dal/auth", () => ({ adminRemoveMfaApp: vi.fn() }));
vi.mock("@/dataFetcher/user", () => ({ useUserMfaApps: vi.fn() }));

const { simpleWarningModal } = vi.mocked(useModal)();
const mockMutate = vi.fn();

type Mfa = NonNullable<ReturnType<typeof useUserMfaApps>["mfa"]>;
const phone = { id: "app-1", appName: "Phone", createdAt: new Date(), verifiedAt: new Date(), lastUsedAt: new Date() };
const tablet = { id: "app-2", appName: "Tablet", createdAt: new Date(), verifiedAt: null, lastUsedAt: null };

const renderSection = (mfa?: Partial<Mfa>, error?: Error) => {
    vi.mocked(useUserMfaApps).mockReturnValue({
        mfa: mfa && { mfaActive: true, default2FAMethod: null, apps: [phone, tablet], ...mfa },
        error,
        mutate: mockMutate,
    });
    return render(<UserOffcanvasMfaSection userId="user-1" />);
};

describe("<UserOffcanvasMfaSection />", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockMutate.mockResolvedValue(undefined);
        vi.mocked(adminRemoveMfaApp).mockResolvedValue(undefined);
    });

    it.each([
        [true, "admin.user.mfa.active"],
        [false, "admin.user.mfa.inactive"],
    ])("shows the effective MFA state (%s)", (mfaActive, text) => {
        renderSection({ mfaActive });
        expect(screen.getByTestId("badge_mfaState")).toHaveTextContent(text);
    });

    it.each([
        ["the app name for an app", phone.id, "Phone"],
        ["email", "email", "admin.user.mfa.email"],
        ["email if the user made no choice", null, "admin.user.mfa.email"],
    ])("shows the default method: %s", (_, default2FAMethod, text) => {
        renderSection({ default2FAMethod });
        expect(screen.getByTestId("txt_defaultMfaMethod")).toHaveTextContent(text);
    });

    it("lists verified and unverified apps with their last use", () => {
        renderSection({});
        const [first, second] = screen.getAllByRole("listitem");
        expect(first).toHaveTextContent("Phone");
        expect(within(first).getByText("admin.user.mfa.verified")).toBeInTheDocument();
        expect(within(first).getByText("admin.user.mfa.lastUsed")).toBeInTheDocument();
        expect(second).toHaveTextContent("Tablet");
        expect(within(second).getByText("admin.user.mfa.unverified")).toBeInTheDocument();
        expect(within(second).getByText("admin.user.mfa.neverUsed")).toBeInTheDocument();
    });

    it("shows a hint if there are no apps", () => {
        renderSection({ apps: [] });
        expect(screen.getByText("admin.user.mfa.noApps")).toBeInTheDocument();
        expect(screen.queryByRole("button")).not.toBeInTheDocument();
    });

    it("shows a spinner while loading and an error if loading failed", () => {
        const { unmount } = renderSection();
        expect(screen.getByRole("status")).toBeInTheDocument();
        unmount();

        renderSection(undefined, new Error("failed"));
        expect(screen.getByRole("alert")).toHaveTextContent("admin.user.mfa.error.load");
        expect(screen.queryByRole("status")).not.toBeInTheDocument();
    });

    it("removes the app only after the confirmation, then reloads the configuration", async () => {
        const user = userEvent.setup();
        renderSection({});

        await user.click(within(screen.getByTestId("div_mfaApp_app-1")).getByRole("button"));
        expect(simpleWarningModal).toHaveBeenCalledWith(expect.objectContaining({
            message: "admin.user.mfa.removeAppConfirm.message",
        }));
        expect(adminRemoveMfaApp).not.toHaveBeenCalled();

        vi.mocked(simpleWarningModal).mock.calls[0][0].primaryFunction();

        await waitFor(() => expect(mockMutate).toHaveBeenCalledTimes(1));
        expect(adminRemoveMfaApp).toHaveBeenCalledWith({ userId: "user-1", appId: "app-1" });
        expect(toast.success).toHaveBeenCalledWith("admin.user.mfa.success.appRemoved");
        await waitFor(() => expect(screen.getAllByRole("button")[0]).toBeEnabled());
    });

    it("shows no message if the admin cancels the step-up dialog", async () => {
        vi.mocked(adminRemoveMfaApp).mockRejectedValue(new StepUpCancelledError());
        const user = userEvent.setup();
        renderSection({});

        await user.click(within(screen.getByTestId("div_mfaApp_app-1")).getByRole("button"));
        await act(async () => vi.mocked(simpleWarningModal).mock.calls[0][0].primaryFunction());

        expect(adminRemoveMfaApp).toHaveBeenCalledTimes(1);
        expect(toast.error).not.toHaveBeenCalled();
        expect(toast.success).not.toHaveBeenCalled();
        expect(screen.getAllByRole("button")[0]).toBeEnabled();
    });

    it("shows an error and reloads if the removal fails", async () => {
        vi.mocked(adminRemoveMfaApp).mockRejectedValue(new Error("failed"));
        const user = userEvent.setup();
        renderSection({});

        await user.click(within(screen.getByTestId("div_mfaApp_app-1")).getByRole("button"));
        vi.mocked(simpleWarningModal).mock.calls[0][0].primaryFunction();

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith("admin.user.mfa.error.removeApp"));
        expect(toast.success).not.toHaveBeenCalled();
        await waitFor(() => expect(mockMutate).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(screen.getAllByRole("button")[0]).toBeEnabled());
    });
});
