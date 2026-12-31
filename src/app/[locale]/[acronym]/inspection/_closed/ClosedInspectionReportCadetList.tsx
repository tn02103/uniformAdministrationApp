import { useScopedI18n } from "@/lib/locales/client";
import { InspectionReviewCadet } from "@/types/deficiencyTypes";
import { useState } from "react";
import { Button, ButtonGroup, Table } from "react-bootstrap";
import style from "./ClosedInspectionReport.module.css";

type AttendanceStatus = InspectionReviewCadet["attendanceStatus"];
const statusOrder: AttendanceStatus[] = ["inspected", "excused", "missing", "resigned"];

/**
 * Member list of an inspection report, sorted by name, with a filter for the attendance.
 * Needs a flex column as parent: from md on it fills the remaining height and scrolls.
 */
export function ClosedInspectionReportCadetList({ cadetList }: { cadetList: InspectionReviewCadet[] }) {
    const t = useScopedI18n("inspection.closed");
    const [filter, setFilter] = useState<AttendanceStatus | null>(null);

    const count = (status: AttendanceStatus) => cadetList.filter((c) => c.attendanceStatus === status).length;
    const entries = cadetList
        .filter((c) => !filter || c.attendanceStatus === filter)
        .sort((a, b) => a.cadet.lastname.localeCompare(b.cadet.lastname) || a.cadet.firstname.localeCompare(b.cadet.firstname));

    const filterButton = (value: AttendanceStatus | null, label: string, amount: number) => (
        <Button
            key={label}
            variant="outline-secondary"
            active={filter === value}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
        >
            {`${label} (${amount})`}
        </Button>
    );

    return (
        <>
            <h6 id="report-cadet-list" className="mt-3 mb-2">{t("report.cadetList")}</h6>
            <ButtonGroup size="sm" className="mb-2 flex-wrap align-self-start" aria-label={t("report.filter.label")}>
                {filterButton(null, t("report.filter.all"), cadetList.length)}
                {statusOrder
                    .filter((status) => count(status) > 0)
                    .map((status) => filterButton(status, t(`report.attendanceStatus.${status}`), count(status)))}
            </ButtonGroup>
            <div className={`${style.cadetList} border rounded`} role="region" aria-labelledby="report-cadet-list" tabIndex={0}>
                <Table size="sm" hover className="mb-0">
                    <thead>
                        <tr>
                            <th>{t("columns.name")}</th>
                            <th>{t("report.attendance")}</th>
                            <th>{t("report.uniformComplete")}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {entries.map((entry) => (
                            <tr key={entry.cadet.id}>
                                <td>{`${entry.cadet.lastname}, ${entry.cadet.firstname}`}</td>
                                <td>{t(`report.attendanceStatus.${entry.attendanceStatus}`)}</td>
                                <td>
                                    {entry.attendanceStatus === "inspected"
                                        ? entry.lastInspection?.uniformComplete
                                            ? "✓"
                                            : "✗"
                                        : "-"}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </Table>
            </div>
        </>
    );
}
