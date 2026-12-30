import { useStepUp } from "@/components/authentication/StepUpProvider";
import { Form } from "@/components/fields/Form";
import { InputFormField } from "@/components/fields/InputFormField";
import { addTwoFactorApp, removeUnverifiedTwoFactorApp, verifyTwoFactorAuthApp } from "@/dal/auth";
import { useScopedI18n } from "@/lib/locales/client";
import { SAFormHandler } from "@/lib/SAFormHandler";
import { twoFactorAppName, TwoFactorFormSchema, TwoFactorFormType } from "@/zod/auth";
import { QRCodeCanvas } from 'qrcode.react';
import { useState } from "react";
import { Modal } from "react-bootstrap";
import { UseFormReturn } from "react-hook-form";
import { toast } from "react-toastify";
import { z } from "zod";

export type AppInformation = {
    url: string;
    appId: string;
}
type AddTwoFactorAppModalProps = {
    onClose: () => void;
}
const Step0FormSchema = z.object({
    appName: twoFactorAppName,
})
type Step0FormType = {
    appName: string;
}
export const AddTwoFactorAppModal = ({ onClose }: AddTwoFactorAppModalProps) => {
    const t = useScopedI18n("profile.twoFactor");
    const tActions = useScopedI18n("common.actions");
    const withStepUp = useStepUp();
    const [step, setStep] = useState<0 | 1 | 2>(0);
    const [data, setData] = useState<AppInformation | null>(null);

    const submitStep0 = (data: { appName: string }, form: UseFormReturn<Step0FormType>) => {
        SAFormHandler(
            withStepUp(() => addTwoFactorApp({ appName: data.appName })),
            form.setError,
            (data) => {
                setData(data);
                setStep(1);
            },
            t("errors.addFailed")
        );
    }
    const handleCancel = () => {
        // step 0: no app was created yet, there is nothing to remove
        if (!data) {
            onClose();
            return;
        }
        removeUnverifiedTwoFactorApp({
            appId: data.appId
        }).then(() => onClose()).catch(() => {
            toast.error(t("errors.cancelFailed"));
            onClose();
        });
    }
    const submitStep2 = (formData: TwoFactorFormType, form: UseFormReturn<TwoFactorFormType>) => {
        if (!data) return;

        verifyTwoFactorAuthApp({ appId: data.appId, token: formData.token })
            .then((verifyResult) => {
                if (verifyResult.success) {
                    onClose();
                    toast.success(t("addApp.success"));
                } else {
                    form.setError("token", { message: verifyResult.error });
                }
            });
    }

    return (
        <Modal show onHide={handleCancel}>
            <Modal.Header closeButton>
                <Modal.Title>{t("addApp.header")}</Modal.Title>
            </Modal.Header>
            {step === 0 && (
                <Form<Step0FormType> onSubmit={submitStep0} zodSchema={Step0FormSchema}>
                    <Modal.Body>
                        <p>{t("addApp.name.message")}</p>
                        <InputFormField name="appName" label={t("addApp.name.label")} />
                    </Modal.Body>
                    <Modal.Footer>
                        <button type="button" className="btn btn-secondary" onClick={handleCancel}>{tActions("cancel")}</button>
                        <button type="submit" className="btn btn-primary">{tActions("nextStep")}</button>
                    </Modal.Footer>
                </Form>
            )}
            {(step === 1 && data) && (
                <>
                    <Modal.Body>
                        <p>{t("addApp.scan.message")}</p>
                        <QRCodeCanvas value={data.url} />
                    </Modal.Body>
                    <Modal.Footer>
                        <button type="button" className="btn btn-secondary" onClick={handleCancel}>{tActions("cancel")}</button>
                        <button type="button" className="btn btn-primary" onClick={() => setStep(2)}>{tActions("nextStep")}</button>
                    </Modal.Footer>
                </>
            )}
            {(step === 2 && data) && (
                <Form<TwoFactorFormType> onSubmit={submitStep2} zodSchema={TwoFactorFormSchema}>
                    <Modal.Body>
                        <p>{t("addApp.verify.message")}</p>
                        <InputFormField name="token" label={t("addApp.verify.label")} />
                    </Modal.Body>
                    <Modal.Footer>
                        <button type="button" className="btn btn-secondary" onClick={() => setStep(1)}>{tActions("prevStep")}</button>
                        <button type="submit" className="btn btn-primary">{t("addApp.verify.confirm")}</button>
                    </Modal.Footer>
                </Form>
            )}
        </Modal>
    )

}