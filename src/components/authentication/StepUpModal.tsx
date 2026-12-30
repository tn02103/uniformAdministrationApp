import { Form } from "@/components/fields/Form";
import { InputFormField } from "@/components/fields/InputFormField";
import { userConfirmStepUp } from "@/dal/auth";
import type { StepUpMethod } from "@/errors/StepUpRequiredException";
import { useScopedI18n } from "@/lib/locales/client";
import { SAFormHandler } from "@/lib/SAFormHandler";
import { StepUpInput, StepUpSchema, StepUpTotpFormSchema } from "@/zod/auth";
import { Modal } from "react-bootstrap";
import { FormStateSubscribe, UseFormReturn } from "react-hook-form";

type StepUpModalProps = {
    /** Decided by the server: TOTP code or password */
    method: StepUpMethod;
    onConfirmed: () => void;
    onCancel: () => void;
};

/** Dialog in which the user confirms their identity before a sensitive action (#824). */
export const StepUpModal = ({ method, onConfirmed, onCancel }: StepUpModalProps) => {
    const t = useScopedI18n("modals.stepUp");
    const tActions = useScopedI18n("common.actions");

    const handleSubmit = (data: StepUpInput, form: UseFormReturn<StepUpInput>) =>
        SAFormHandler(userConfirmStepUp(data), form.setError, onConfirmed, t("error"));

    return (
        <Modal show onHide={onCancel} data-testid="div_stepUp" aria-labelledby="stepUpHeader">
            <Modal.Header closeButton>
                <Modal.Title id="stepUpHeader">{t("header")}</Modal.Title>
            </Modal.Header>
            <Form<StepUpInput>
                formName="stepUp"
                onSubmit={handleSubmit}
                zodSchema={method === "totp" ? StepUpTotpFormSchema : StepUpSchema}
            >
                <Modal.Body>
                    <p>{t(`${method}.message`)}</p>
                    <InputFormField<StepUpInput>
                        name="credential"
                        label={t(`${method}.label`)}
                        type={method === "totp" ? "text" : "password"}
                    />
                </Modal.Body>
                <Modal.Footer>
                    <button type="button" className="btn btn-secondary" onClick={onCancel}>{tActions("cancel")}</button>
                    <FormStateSubscribe
                        render={({ isSubmitting }) => (
                            <button type="submit" className="btn btn-primary" disabled={isSubmitting}>{t("confirm")}</button>
                        )}
                    />
                </Modal.Footer>
            </Form>
        </Modal>
    );
};
