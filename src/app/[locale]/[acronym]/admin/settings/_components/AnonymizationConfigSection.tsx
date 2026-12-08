"use client";

import { Form } from "@/components/fields/Form";
import { FormConditional } from "@/components/fields/form/FormConditional";
import { NumberInputFormField } from "@/components/fields/NumberInputFormField";
import { SelectFormField } from "@/components/fields/SelectFormField";
import { updateOrganisationAnonymizationConfig } from "@/dal";
import { useI18n } from "@/lib/locales/client";
import { UpdateAnonymizationConfigInput, updateAnonymizationConfigSchema } from "@/zod/organisation";
import { faCircleInfo } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Button, Collapse } from "react-bootstrap";
import { FormStateSubscribe, UseFormReturn } from "react-hook-form";
import { toast } from "react-toastify";

type AnonymizationConfig = {
    anonymizationMode: "MANUAL" | "AFTER_DAYS" | "IMMEDIATELY";
    anonymizationDelayDays: number | null;
};

type Props = {
    /** Current anonymisation config fetched server-side. */
    initialConfig: AnonymizationConfig;
};

const EXPLANATION_ID = "anonymization-explanation";

/**
 * Form section for configuring the anonymisation policy.
 * Contains a collapsible explanation of what anonymisation means and what each mode does.
 * Calls updateAnonymizationConfig on submit and refreshes server data.
 */
export const AnonymizationConfigSection = ({ initialConfig }: Props) => {
    const t = useI18n();
    const router = useRouter();
    const [showExplanation, setShowExplanation] = useState(false);

    const modeOptions = [
        { value: "MANUAL", label: t("admin.settings.anonymization.modes.MANUAL") },
        { value: "AFTER_DAYS", label: t("admin.settings.anonymization.modes.AFTER_DAYS") },
        { value: "IMMEDIATELY", label: t("admin.settings.anonymization.modes.IMMEDIATELY") },
    ];

    const handleSubmit = async (data: UpdateAnonymizationConfigInput, form: UseFormReturn<UpdateAnonymizationConfigInput>) => {
        const delayDays = data.anonymizationMode === "AFTER_DAYS" ? (data.anonymizationDelayDays ?? undefined) : undefined;
        await updateOrganisationAnonymizationConfig({
            anonymizationMode: data.anonymizationMode,
            anonymizationDelayDays: delayDays,
        }).then(() => {
            toast.success(t("admin.settings.anonymization.success"));
            form.reset({ anonymizationMode: data.anonymizationMode, anonymizationDelayDays: delayDays });
            router.refresh();
        }).catch(() => {
            toast.error(t("admin.settings.anonymization.error"));
        });
    };

    return (
        <div style={{ minWidth: "400px" }}>
            <h2>{t("admin.settings.anonymization.header")}</h2>
            <hr />
            <Button
                variant="link"
                className="p-0 text-decoration-none"
                aria-expanded={showExplanation}
                aria-controls={EXPLANATION_ID}
                onClick={() => setShowExplanation((prev) => !prev)}
            >
                <FontAwesomeIcon icon={faCircleInfo} className="me-2" />
                {t("admin.settings.anonymization.explanation.toggle")}
            </Button>
            <Collapse in={showExplanation} mountOnEnter unmountOnExit>
                <div id={EXPLANATION_ID}>
                    <Alert variant="info" className="mt-2 mb-0" style={{ maxWidth: "600px" }}>
                        <p>{t("admin.settings.anonymization.explanation.description")}</p>
                        <p>{t("admin.settings.anonymization.explanation.deletionNote")}</p>
                        <p className="mb-1">{t("admin.settings.anonymization.explanation.modesIntro")}</p>
                        <ul className="mb-0">
                            <li>{t("admin.settings.anonymization.explanation.modes.MANUAL")}</li>
                            <li>{t("admin.settings.anonymization.explanation.modes.AFTER_DAYS")}</li>
                            <li>{t("admin.settings.anonymization.explanation.modes.IMMEDIATELY")}</li>
                        </ul>
                    </Alert>
                </div>
            </Collapse>
            <Form<UpdateAnonymizationConfigInput>
                formName="anonymizationConfig"
                aria-label={t("admin.settings.anonymization.header")}
                onSubmit={handleSubmit}
                defaultValues={{
                    anonymizationMode: initialConfig.anonymizationMode,
                    anonymizationDelayDays: initialConfig.anonymizationDelayDays ?? 1,
                }}
                zodSchema={updateAnonymizationConfigSchema}
            >
                <div className="mt-3">
                    <SelectFormField
                        name="anonymizationMode"
                        label={t("admin.settings.anonymization.anonymizationMode")}
                        options={modeOptions}
                        selectClassName="w-auto"
                    />
                </div>
                <FormConditional
                    name="anonymizationMode"
                    condition={(value) => value === "AFTER_DAYS"}
                >
                    <div className="mt-3">
                        <NumberInputFormField
                            name="anonymizationDelayDays"
                            label={t("admin.settings.anonymization.anonymizationDelayDays")}
                            className="w-auto"
                        />
                    </div>
                </FormConditional>
                <FormStateSubscribe
                    render={({ isDirty, isSubmitting }) => (
                        <Button type="submit" variant="primary" className="mt-3" disabled={!isDirty || isSubmitting}>
                            {t("common.actions.save")}
                        </Button>
                    )}
                />
            </Form>
        </div >
    );
};
