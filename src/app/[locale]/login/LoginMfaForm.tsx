"use client";

import { Form } from "@/components/fields/Form";
import { InputFormField } from "@/components/fields/InputFormField";
import { SelectFormField } from "@/components/fields/SelectFormField";
import { resendLoginEmailCode, userLoginMfa } from "@/dal/auth";
import type { LoginMfaMethod } from "@/dal/auth/data/loginChallenge";
import { useI18n } from "@/lib/locales/client";
import { LoginMfaFormSchema, LoginMfaFormType } from "@/zod/auth";
import { faSpinner } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useState } from "react";
import { Alert, Button, Col, Row } from "react-bootstrap";
import { UseFormReturn } from "react-hook-form";
import { toast } from "react-toastify";
import { LoginFormAlert, LoginState } from "./LoginFormAlert";

type LoginMfaFormProps = {
    /** Second factors of the login challenge; the first one is the user's default */
    methods: LoginMfaMethod[];
    onSuccess: () => void;
    /** The login challenge is gone: go back to the password step and show `state` there */
    onRestart: (state: LoginState) => void;
}

/**
 * Second step of the login: sends only `{ method, code }`. The challenge is bound to the browser by an httpOnly
 * cookie, so neither the password nor a challenge id is sent again.
 * Switching to email or pressing "resend" sends a new email code for the same challenge.
 */
export const LoginMfaForm = ({ methods, onSuccess, onRestart }: LoginMfaFormProps) => {
    const t = useI18n();
    const [state, setState] = useState<LoginState>("null");
    const [selectedMethod, setSelectedMethod] = useState<string>(methods[0].id);
    const [info, setInfo] = useState<"emailCodeSent" | "codeResent" | null>(methods[0].type === "email" ? "emailCodeSent" : null);
    const [resending, setResending] = useState(false);

    const isEmail = selectedMethod === "email";

    const sendEmailCode = async (isResend: boolean) => {
        setResending(true);
        setState("null");
        try {
            const result = await resendLoginEmailCode();
            if (result.success) {
                setInfo(isResend ? "codeResent" : "emailCodeSent");
                return;
            }
            setInfo(null);
            if (result.restartLogin) {
                onRestart("challengeClosed");
            } else if (result.exceptionType === "TooManyRequests") {
                setState("tooManyRequests");
            } else {
                toast.error(t('login.error.unknown'));
            }
        } finally {
            setResending(false);
        }
    }

    const onMethodChange = (value: string | number) => {
        setSelectedMethod(String(value));
        setState("null");
        if (value === "email") {
            sendEmailCode(false);
        } else {
            setInfo(null);
        }
    }

    const onSubmit = async (data: LoginMfaFormType, form: UseFormReturn<LoginMfaFormType>) => {
        setState("submitting");
        const response = await userLoginMfa({ method: data.method, code: data.code });
        if (response.loginSuccessful) {
            setState("success");
            onSuccess();
            return;
        }

        if (response.restartLogin) {
            onRestart(response.exceptionType === "User Blocked" ? "userBlocked" : "challengeClosed");
            return;
        }
        form.setValue("code", "");
        switch (response.exceptionType) {
            case "TooManyRequests":
                setState("tooManyRequests");
                break;
            case "User Blocked":
                setState("userBlocked");
                break;
            case "AuthenticationFailed":
                setState("wrongCode");
                break;
            default:
                setState("null");
                toast.error(t('login.error.unknown'));
        }
    }

    return (
        <Form<LoginMfaFormType>
            onSubmit={onSubmit}
            zodSchema={LoginMfaFormSchema}
            defaultValues={{ method: methods[0].id, code: "" }}
            formName="loginMfa"
        >
            <LoginFormAlert loginState={state} />
            {info &&
                <Alert variant="info" style={{ maxWidth: "400px" }} data-testid="alert_mfa_info">
                    {t(`login.info.${info}`)}
                </Alert>
            }
            {!info && !isEmail &&
                <p className="text-muted small">{t('login.info.totpCode')}</p>
            }
            {methods.length > 1 &&
                <div className="mb-3">
                    <SelectFormField<LoginMfaFormType>
                        name="method"
                        label={t('login.label.mfaMethod')}
                        options={methods.map(m => ({
                            value: m.id,
                            label: m.type === "email"
                                ? t('login.label.mfaMethodEmail')
                                : t('login.label.mfaMethodTotp', { name: m.name }),
                        }))}
                        onValueChange={onMethodChange}
                    />
                </div>
            }
            <div className="mb-3">
                <InputFormField<LoginMfaFormType>
                    name="code"
                    label={t('login.label.twoFactorCode')}
                    autoComplete="one-time-code"
                />
            </div>
            <Row>
                <Col>
                    <Button variant="primary" type="submit" disabled={state === "submitting" || resending} data-testid="btn_login">
                        {(state === "submitting") ?
                            <FontAwesomeIcon icon={faSpinner} className="mx-3 fa-spin-pulse" />
                            : t('login.label.login')
                        }
                    </Button>
                </Col>
                <Col className="d-flex flex-column align-items-end justify-content-center">
                    {isEmail &&
                        <Button variant="link" size="sm" className="p-0" onClick={() => sendEmailCode(true)} disabled={resending} data-testid="btn_resend_code">
                            {t('login.label.resendCode')}
                        </Button>
                    }
                    <Button variant="link" size="sm" className="p-0 text-muted" onClick={() => onRestart("null")} data-testid="btn_back_to_login">
                        {t('login.label.backToLogin')}
                    </Button>
                </Col>
            </Row>
        </Form>
    );
}
