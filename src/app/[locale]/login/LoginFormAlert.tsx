import { useScopedI18n } from "@/lib/locales/client";
import { Alert } from "react-bootstrap";

export type LoginState = "error" | "success" | "userBlocked" | "tooManyRequests" | "wrongCode" | "challengeClosed" | "null" | "submitting";

const messageKeys = {
    userBlocked: "userBlocked",
    tooManyRequests: "tooManyRequests",
    error: "failed",
    wrongCode: "wrongCode",
    challengeClosed: "challengeClosed",
} as const;

/**
 * Error alert of the login steps. Renders nothing for states without an error.
 */
export const LoginFormAlert = ({ loginState }: { loginState: LoginState }) => {
    const t = useScopedI18n("login.error");
    if (!(loginState in messageKeys)) {
        return null;
    }
    return (
        <Alert variant="danger" style={{ maxWidth: "400px" }} data-testid="alert_login_error">
            {t(messageKeys[loginState as keyof typeof messageKeys])}
        </Alert>
    );
}
