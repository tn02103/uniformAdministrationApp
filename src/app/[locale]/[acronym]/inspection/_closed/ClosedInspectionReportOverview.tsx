import { formatOverviewValue, getInspectionReviewOverview } from "@/lib/inspectionReviewOverview";
import { useScopedI18n } from "@/lib/locales/client";
import { InspectionReview } from "@/types/deficiencyTypes";
import { Card, Col, Row } from "react-bootstrap";

/**
 * The figures of an inspection report as cards.
 */
export function ClosedInspectionReportOverview({ report }: { report: InspectionReview }) {
    const t = useScopedI18n("inspection.closed.report.overview");

    return (
        <Row xs={1} md={2} className="g-2">
            {getInspectionReviewOverview(report).map((card) => (
                <Col key={card.title}>
                    <Card as="section" className="h-100" aria-labelledby={`report-overview-${card.title}`}>
                        <Card.Header className="d-flex justify-content-between py-1 px-2 fw-bold">
                            <span id={`report-overview-${card.title}`}>{t(card.title)}</span>
                            {"total" in card && <span>{card.total}</span>}
                        </Card.Header>
                        <Card.Body as="dl" className="py-1 px-2 mb-0 small">
                            {card.rows.map((row) => (
                                <div
                                    key={row.label}
                                    className={`d-flex justify-content-between gap-2 ${"sub" in row ? "ps-3 text-secondary" : ""}`}
                                >
                                    <dt className="fw-normal">{t(row.label)}</dt>
                                    <dd className="mb-0 text-nowrap">{formatOverviewValue(row)}</dd>
                                </div>
                            ))}
                        </Card.Body>
                    </Card>
                </Col>
            ))}
        </Row>
    );
}
