"use client";

import { useStepUp } from "@/components/authentication/StepUpProvider";
import { Form } from "@/components/fields/Form";
import { RadioGroupFormField } from "@/components/fields/RadioGroupFormField";
import { updateOrganisationMfaConfig } from "@/dal";
import { useI18n } from "@/lib/locales/client";
import { isStepUpCancelled } from "@/lib/stepUpCancelled";
import { UpdateMfaConfigInput, updateMfaConfigSchema } from "@/zod/organisation";
import { useRouter } from "next/navigation";
import { Button } from "react-bootstrap";
import { FormStateSubscribe, UseFormReturn } from "react-hook-form";
import { toast } from "react-toastify";

type Props = {
    /** Current organisation 2FA config fetched server-side. */
    initialConfig: UpdateMfaConfigInput;
};

/**
 * Form section for configuring the organisation-wide two-factor-authentication rule.
 * Calls updateOrganisationMfaConfig on submit and refreshes server data.
 */
export const TwoFactorAuthConfigSection = ({ initialConfig }: Props) => {
    const t = useI18n();
    const router = useRouter();
    const withStepUp = useStepUp();

    const options = [
        {
            value: "optional",
            label: t("admin.settings.twoFactorAuth.rules.optional.label"),
            description: t("admin.settings.twoFactorAuth.rules.optional.description"),
        },
        {
            value: "administrators",
            label: t("admin.settings.twoFactorAuth.rules.administrators.label"),
            description: t("admin.settings.twoFactorAuth.rules.administrators.description"),
        },
        {
            value: "required",
            label: t("admin.settings.twoFactorAuth.rules.required.label"),
            description: t("admin.settings.twoFactorAuth.rules.required.description"),
        },
    ];

    const handleSubmit = async (data: UpdateMfaConfigInput, form: UseFormReturn<UpdateMfaConfigInput>) => {
        await withStepUp(() => updateOrganisationMfaConfig(data)).then((result) => {
            toast.success(t("admin.settings.twoFactorAuth.success"));
            form.reset(result);
            router.refresh();
        }).catch((error) => {
            if (isStepUpCancelled(error)) return;
            toast.error(t("admin.settings.twoFactorAuth.error"));
        });
    };

    return (
        <div className="w-100">
            <h2>{t("admin.settings.twoFactorAuth.header")}</h2>
            <hr />
            <Form<UpdateMfaConfigInput>
                formName="twoFactorAuthConfig"
                aria-label={t("admin.settings.twoFactorAuth.header")}
                onSubmit={handleSubmit}
                defaultValues={initialConfig}
                zodSchema={updateMfaConfigSchema}
            >
                <RadioGroupFormField<UpdateMfaConfigInput>
                    name="twoFactorAuthRule"
                    label={t("admin.settings.twoFactorAuth.twoFactorAuthRule")}
                    options={options}
                />
                <FormStateSubscribe
                    render={({ isDirty, isSubmitting }) => (
                        <Button type="submit" variant="primary" className="mt-2" disabled={!isDirty || isSubmitting}>
                            {t("common.actions.save")}
                        </Button>
                    )}
                />
            </Form>
        </div>
    );
};
