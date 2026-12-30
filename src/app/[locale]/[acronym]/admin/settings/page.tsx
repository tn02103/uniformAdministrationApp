import { getOrganisationAnonymizationConfig, getOrganisationMfaConfig } from "@/dal/organisation";
import { getResignationProcessTemplateList } from "@/dal";
import { getI18n } from "@/lib/locales/config";
import { AnonymizationConfigSection } from "./_components/AnonymizationConfigSection";
import { ResignationProcessTemplateSection } from "./_components/ResignationProcessTemplateSection";
import { TwoFactorAuthConfigSection } from "./_components/TwoFactorAuthConfigSection";

/** Shared width of all settings sections; the grey page box only adds its padding around it. */
const SECTION_WIDTH = "600px";

/**
 * Admin settings page — server component.
 * Fetches 2FA config, anonymisation config and return process templates server-side.
 */
export default async function AdminSettingsPage() {
    const t = await getI18n();
    const [mfaConfig, config, templates] = await Promise.all([
        getOrganisationMfaConfig(),
        getOrganisationAnonymizationConfig(),
        getResignationProcessTemplateList(),
    ]);

    return (
        <div className="mx-auto bg-light rounded p-0 pt-2" style={{ maxWidth: `calc(${SECTION_WIDTH} + 3rem)` }}>
            <h1 className="text-center pt-3">{t('admin.settings.header')}</h1>
            <div className="d-flex flex-column gap-4 p-3 p-md-4">
                <TwoFactorAuthConfigSection initialConfig={mfaConfig} />
                <AnonymizationConfigSection initialConfig={config} />
                <ResignationProcessTemplateSection
                    initialTemplates={templates}
                    resignationProcessEnabled={config.resignationProcessEnabled}
                />
            </div>
        </div>
    );
}
