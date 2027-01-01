"use client";

import { useClosedInspectionReport } from "@/dataFetcher/inspection";
import dayjs from "@/lib/dayjs";
import { useScopedI18n } from "@/lib/locales/client";
import { Offcanvas } from "react-bootstrap";
import { ClosedInspectionReportCadetList } from "./ClosedInspectionReportCadetList";
import { ClosedInspectionReportOverview } from "./ClosedInspectionReportOverview";

type ClosedInspectionReportOffcanvasProps = {
    /** ID of the closed inspection to display the report for. */
    inspectionId: string;
    onClose: () => void;
};

/**
 * Offcanvas panel showing a read-only report for a completed inspection.
 */
export function ClosedInspectionReportOffcanvas({ inspectionId, onClose }: ClosedInspectionReportOffcanvasProps) {
    const t = useScopedI18n("inspection.closed");
    const { inspectionReport } = useClosedInspectionReport(inspectionId);

    return (
        <Offcanvas
            show
            backdrop={false}
            onHide={onClose}
            placement="end"
            scroll
            style={{ width: "700px", maxWidth: "100%" }}
            aria-labelledby="offcanvas-closed-inspection-report"
        >
            <Offcanvas.Header closeButton className="border-bottom align-items-start">
                <div className="d-flex flex-wrap flex-grow-1 justify-content-between align-items-center gap-2 me-3">
                    <div>
                        <Offcanvas.Title id="offcanvas-closed-inspection-report">
                            {t("report.title")}{inspectionReport && `: ${inspectionReport.name}`}
                        </Offcanvas.Title>
                        {inspectionReport && (
                            <div className="text-secondary">
                                {`${dayjs(inspectionReport.date).format("DD.MM.YYYY")} · ${inspectionReport.timeStart} - ${inspectionReport.timeEnd}`}
                            </div>
                        )}
                    </div>
                    <a
                        href={`/api/inspection/${inspectionId}/report`}
                        download
                        className="btn btn-sm btn-outline-secondary"
                        aria-label={t("actions.downloadXlsx")}
                    >
                        {t("actions.downloadXlsx")}
                    </a>
                </div>
            </Offcanvas.Header>
            <Offcanvas.Body className="d-flex flex-column">
                {inspectionReport && (
                    <>
                        <ClosedInspectionReportOverview report={inspectionReport} />
                        {/* key: start without filter when another inspection is opened */}
                        <ClosedInspectionReportCadetList key={inspectionId} cadetList={inspectionReport.cadetList} />
                    </>
                )}
            </Offcanvas.Body>
        </Offcanvas>
    );
}
