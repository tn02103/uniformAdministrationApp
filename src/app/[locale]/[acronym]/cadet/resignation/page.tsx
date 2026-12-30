import { getResignationProcessConfig } from "@/dal/organisation/config/resignationProcess";
import { getActiveResignationProcessList, getResignedMemberlist } from "@/dal/cadet/resignation/process";
import { AnonymizationMode } from "@/prisma/client";
import { getScopedI18n } from "@/lib/locales/config";
import ActiveResignationProcesses from "./ActiveResignationProcesses";
import FinishedResignations from "./FinishedResignations";

export default async function ResignationOverviewPage() {
    const t = await getScopedI18n("resignation.managementOverview");

    const [activeExitProcesses, exitedMembers, config] = await Promise.all([
        getActiveResignationProcessList(),
        getResignedMemberlist(),
        getResignationProcessConfig(),
    ]);
    // The expected anonymization date is only shown if the scheduled job anonymizes the members of this organisation
    const anonymizationDelayDays = config.anonymizationMode === AnonymizationMode.AFTER_DAYS
        ? config.anonymizationDelayDays
        : null;

    return (
        <div className="container-lg content-center bg-light rounded px-md-3 px-xl-5 p-0">
            <div className="row pt-2 pb-2 m-0">
                <h1 data-testid="div_cadetListHeader" className="text-center">{t('header')}</h1>

            </div>
            <ActiveResignationProcesses membersWithActiveProcess={activeExitProcesses} />
            <FinishedResignations finishedExitProcesses={exitedMembers} anonymizationDelayDays={anonymizationDelayDays} />
            {false && <div style={{ height: "200px" }}></div>}
        </div>
    );
}
