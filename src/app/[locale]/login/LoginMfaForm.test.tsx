import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import german from "@/../public/locales/de";
import english from "@/../public/locales/en";
import { userLoginMfa, resendLoginEmailCode } from "@/dal/auth";
import { LoginMfaForm } from "./LoginMfaForm";

vi.mock("@/dal/auth", () => ({
    userLoginMfa: vi.fn(),
    resendLoginEmailCode: vi.fn(),
}));

const mockUserLoginMfa = vi.mocked(userLoginMfa);

describe("LoginMfaForm validation", () => {
    const renderForm = () => render(
        <LoginMfaForm methods={[{ id: "email", type: "email" }]} onSuccess={vi.fn()} onRestart={vi.fn()} />
    );
    const codeInput = () => screen.getByLabelText("login.label.twoFactorCode");
    const submit = () => screen.getByTestId("btn_login");

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(resendLoginEmailCode).mockResolvedValue({ success: true });
    });

    it.each([
        ["empty", "", "string.required"],
        ["too short", "123", "string.lengthRequired;value:6"],
        ["too long", "1234567", "string.lengthRequired;value:6"],
        ["not numeric", "12a456", "string.numeric"],
    ])("shows a translatable message for a %s code", async (_, code, message) => {
        const user = userEvent.setup();
        renderForm();

        if (code) await user.type(codeInput(), code);
        await user.click(submit());

        await waitFor(() => {
            expect(screen.getByText(message)).toBeInTheDocument();
        });
        expect(mockUserLoginMfa).not.toHaveBeenCalled();
    });

    it("uses message keys that exist in both locales", () => {
        for (const locale of [german, english]) {
            expect(locale.common.error.string.required).toBeTruthy();
            expect(locale.common.error.string.lengthRequired).toContain("{value}");
            expect(locale.common.error.string.numeric).toBeTruthy();
        }
    });

    it("submits a valid code", async () => {
        const user = userEvent.setup();
        mockUserLoginMfa.mockResolvedValue({ loginSuccessful: true });
        renderForm();

        await user.type(codeInput(), "123456");
        await user.click(submit());

        await waitFor(() => {
            expect(mockUserLoginMfa).toHaveBeenCalledWith({ method: "email", code: "123456" });
        });
    });
});
