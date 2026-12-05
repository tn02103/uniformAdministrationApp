"use client";
import { useModal } from "@/components/modals/modalProvider";
import { Table } from "@/components/Tables/Table";
import { anonymizeCadet } from "@/dal";
import { TableColumns, TableRowActions } from "@/components/Tables/TableTypes";
import { getAnonymizationDueDate, getResignationExitDate } from "@/lib/anonymization";
import dayjs from "@/lib/dayjs";
import { useScopedI18n } from "@/lib/locales/client";
import { CadetWithNonNullResignationProcess, CadetWithResignationProcess } from "@/types/resignationProcessTypes";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { toast } from "react-toastify";
import ResignationProcessOffcanvas from "./ResignationProcessOffcanvas";

type FinishedResignationsProps = {
    finishedExitProcesses: CadetWithResignationProcess[];
    /** Waiting period of the scheduled anonymization. Null or omitted when the organisation does not use anonymizationMode AFTER_DAYS. */
    anonymizationDelayDays?: number | null;
};

export default function FinishedResignations({ finishedExitProcesses, anonymizationDelayDays = null }: FinishedResignationsProps) {
    const t = useScopedI18n("resignation.managementOverview");
    const tCommon = useScopedI18n("common");

    const [openProcessMemberId, setOpenProcessMemberId] = useState<string | null>(null);
    const openProcess = useMemo(() =>
        finishedExitProcesses.find(member =>
            member.id === openProcessMemberId
            && member.resignationProcess !== null
        ) as null | CadetWithNonNullResignationProcess,
        [openProcessMemberId, finishedExitProcesses]
    );

    const modal = useModal();
    const router = useRouter();

    /** Anonymizes the member right away, independent of the anonymization mode of the organisation. */
    const deleteMember = useCallback((member: CadetWithResignationProcess) => {
        const cadet = member.fullname;
        modal.showMessageModal(
            t('delete.header', { cadet }),
            t('delete.message', { cadet }),
            [
                {
                    type: "outline-secondary",
                    option: tCommon('actions.cancel'),
                    function: () => { },
                    testId: "btn_cancel",
                },
                {
                    type: "danger",
                    option: tCommon('actions.delete'),
                    function: () => anonymizeCadet({ cadetId: member.id })
                        .then(() => {
                            toast.success(t('delete.success', { cadet }));
                            router.refresh();
                        })
                        .catch((e) => {
                            console.error(e);
                            toast.error(t('delete.error'));
                        }),
                    testId: "btn_delete",
                },
            ],
            "danger",
        );
    }, [modal, router, t, tCommon]);

    const tableColumns: TableColumns<CadetWithResignationProcess>[] = useMemo(() => [
        {
            key: "fullname",
            label: t('tableheaders.cadet')
        },
        {
            key: "resignedAt",
            label: t('tableheaders.exitDate'),
            // For members with a process the exit date is when the process was finished
            render: (_, row) => {
                const exitDate = getResignationExitDate(row);
                return exitDate ? dayjs(exitDate).format("DD.MM.YYYY HH:mm") : "";
            },
        },
        {
            key: "resignationProcess",
            label: t('tableheaders.hasProcess'),
            visibleBreakpoint: "sm",
            render: (_, row) => row.resignationProcess ? tCommon('yes') : tCommon('no'),
        },
        {
            key: "resignationProcess.createdAt",
            label: t('tableheaders.exitStartDate'),
            dataType: "datetime",
            visibleBreakpoint: "lg",
        },
        {
            key: "resignationProcess.checklistItems",
            label: t('tableheaders.todos'),
            visibleBreakpoint: "sm",
            render: (itemStatuses) => {
                if (!itemStatuses) return "";
                return ` ${itemStatuses?.filter(item => item.completedAt).length} / ${itemStatuses?.length}`;
            }
        },
        {
            visibleBreakpoint: "xl",
            key: "uniformIssued",
            label: t('tableheaders.uniformAndMaterialReturned'),
            render: (_, { uniformIssued, materialIssued }) => `
            ${uniformIssued.length > 0 ? tCommon('no') : tCommon('yes')} / ${materialIssued.length > 0 ? tCommon('no') : tCommon('yes')}
            `,
        },
        {
            key: "resignationProcess.template.name",
            label: t('tableheaders.template'),
            visibleBreakpoint: "md"
        },
        ...(anonymizationDelayDays === null ? [] : [{
            // deletedAt is set by the anonymization, so the column shows when it is expected to happen
            key: "deletedAt",
            label: t('tableheaders.expectedAnonymization'),
            visibleBreakpoint: "md",
            render: (_, row) => {
                const exitDate = getResignationExitDate(row);
                return exitDate ? dayjs(getAnonymizationDueDate(exitDate, anonymizationDelayDays)).format("DD.MM.YYYY") : "";
            },
        } satisfies TableColumns<CadetWithResignationProcess>]),
    ], [t, tCommon, anonymizationDelayDays]);

    const tableRowActions: TableRowActions<CadetWithResignationProcess> = useMemo(() => [
        { actionKey: "delete", onClick: (row) => deleteMember(row), label: tCommon('actions.delete') },
        {
            actionKey: "open",
            onClick: (row) => setOpenProcessMemberId(row.id),
            label: tCommon('actions.open'),
            isVisible: (row) => row.resignationProcess !== null,
        },
    ], [deleteMember, setOpenProcessMemberId, tCommon]);

    return (
        <div>
            <h2>{t('headerFinished')}</h2>
            <Table<CadetWithResignationProcess>
                data={finishedExitProcesses}
                columns={tableColumns}
                rowActions={tableRowActions}
                mobileActionBreakpoint="lg"
                getRowId={(row) => row.id}
                noDataText={t('noDataFinished')}
            />
            {openProcess && (
                <ResignationProcessOffcanvas member={openProcess} onClose={() => setOpenProcessMemberId(null)} editable={false} />
            )}
        </div>
    );
}
