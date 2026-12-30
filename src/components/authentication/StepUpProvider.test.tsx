import { userConfirmStepUp } from "@/dal/auth";
import { StepUpRequiredException } from "@/errors/StepUpRequiredException";
import { isStepUpCancelled } from "@/lib/stepUpCancelled";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StepUpProvider, useStepUp } from "./StepUpProvider";

vi.unmock("@/components/authentication/StepUpProvider");
vi.mock("@/dal/auth", () => ({ userConfirmStepUp: vi.fn() }));

const mockConfirm = vi.mocked(userConfirmStepUp);
const action = vi.fn<() => Promise<string>>();
const onResult = vi.fn();
const onError = vi.fn();

/** Error as the browser receives it in production: only the digest is left */
const productionError = (digest: string) => Object.assign(new Error("An error occurred"), { digest });

const Caller = () => {
    const withStepUp = useStepUp();
    return <button onClick={() => withStepUp(action).then(onResult, onError)}>run</button>;
};

describe("StepUpProvider", () => {
    const user = userEvent.setup();
    const runAction = async () => {
        render(<StepUpProvider><Caller /></StepUpProvider>);
        await user.click(screen.getByRole("button", { name: "run" }));
    };
    const submit = async (value: string, label: string) => {
        await user.type(await screen.findByLabelText(new RegExp(label)), value);
        await user.click(screen.getByRole("button", { name: "modals.stepUp.confirm" }));
    };

    beforeEach(() => {
        vi.resetAllMocks();
        mockConfirm.mockResolvedValue({ success: true });
    });

    it("runs the action without a dialog if no confirmation is needed", async () => {
        action.mockResolvedValue("done");
        await runAction();

        await waitFor(() => expect(onResult).toHaveBeenCalledWith("done"));
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("asks for the password and runs the action again after the confirmation", async () => {
        action.mockRejectedValueOnce(productionError(new StepUpRequiredException("password").digest)).mockResolvedValue("done");
        await runAction();
        await submit("secret", "modals.stepUp.password.label");

        await waitFor(() => expect(onResult).toHaveBeenCalledWith("done"));
        expect(mockConfirm).toHaveBeenCalledExactlyOnceWith({ credential: "secret" });
        expect(action).toHaveBeenCalledTimes(2);
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    it("asks for a 6-digit code if the user has a TOTP app", async () => {
        action.mockRejectedValueOnce(productionError(new StepUpRequiredException("totp").digest)).mockResolvedValue("done");
        await runAction();
        await submit("12", "modals.stepUp.totp.label");
        expect(await screen.findByRole("alert")).toBeInTheDocument();
        expect(mockConfirm).not.toHaveBeenCalled();

        await submit("3456", "modals.stepUp.totp.label");
        await waitFor(() => expect(mockConfirm).toHaveBeenCalledWith({ credential: "123456" }));
    });

    it("shows a wrong credential in the dialog and does not run the action", async () => {
        action.mockRejectedValue(new StepUpRequiredException("password"));
        mockConfirm.mockResolvedValue({ error: { formElement: "credential", message: "custom.auth.stepUp.passwordInvalid" } });
        await runAction();
        await submit("wrong", "modals.stepUp.password.label");

        expect(await screen.findByText("custom.auth.stepUp.passwordInvalid")).toBeInTheDocument();
        expect(action).toHaveBeenCalledTimes(1);
    });

    it("rejects with StepUpCancelledError if the user cancels", async () => {
        action.mockRejectedValue(new StepUpRequiredException("password"));
        await runAction();
        await user.click(await screen.findByRole("button", { name: "common.actions.cancel" }));

        await waitFor(() => expect(onError).toHaveBeenCalled());
        expect(isStepUpCancelled(onError.mock.calls[0][0])).toBe(true);
        expect(action).toHaveBeenCalledTimes(1);
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    it("passes other errors on without a dialog", async () => {
        const error = productionError("1234");
        action.mockRejectedValue(error);
        await runAction();

        await waitFor(() => expect(onError).toHaveBeenCalledWith(error));
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
});
