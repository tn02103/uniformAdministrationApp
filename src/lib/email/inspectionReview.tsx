import dayjs from "@/lib/dayjs";
import { InspectionReview } from "@/types/deficiencyTypes";
import { Html } from "@react-email/html";
import { render } from "@react-email/render";
import de from "@/../public/locales/de";
import { generateInspectionReviewXLSX } from "../fileCreations/inspectionReview";
import { formatOverviewValue, getInspectionReviewOverview } from "../inspectionReviewOverview";
import { getMailAgend } from "./mailagend";

const labels = de.inspection.closed.report.overview;

export async function sendInspectionReviewMail(emails: string[], inspreview: InspectionReview) {

    const workbook = generateInspectionReviewXLSX(inspreview);
    const buffer = await workbook.xlsx.writeBuffer();
    getMailAgend().sendMail({
        to: emails,
        subject: 'Uniformkontrolle Beendet',
        html: await render(InspectionReviewMailBody(inspreview)),
        attachments: [{
            filename: `${inspreview.name}-${dayjs(inspreview.date).format('DD.MM.YYYY')}.xlsx`,
            contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            content: buffer as any,
        }]
    });
}

const color = { border: '#adb5bd', header: '#f1f3f5', secondary: '#6c757d' };

/**
 * The same cards as in the side panel. Mail clients need tables and inline styles;
 * the media query only stacks the cards on small screens.
 */
function InspectionReviewMailBody(inspreview: InspectionReview) {
    const cards = getInspectionReviewOverview(inspreview);
    return (
        <Html lang="de">
            {/* eslint-disable-next-line @next/next/no-head-element -- email, not a page */}
            <head>
                <meta name="viewport" content="width=device-width, initial-scale=1" />
                <style>{'@media (max-width: 600px) { .card { display: block !important; width: auto !important; margin-bottom: 12px; } }'}</style>
            </head>
            <body style={{ fontFamily: 'Arial, Helvetica, sans-serif', fontSize: '14px', color: '#212529' }}>
                <h1 style={{ fontSize: '22px', margin: '0 0 4px' }}>Uniformkontrolle: {inspreview.name}</h1>
                <p style={{ margin: '0 0 12px', color: color.secondary }}>
                    {`${dayjs(inspreview.date).format('DD.MM.YYYY')} · ${inspreview.timeStart} - ${inspreview.timeEnd}`}
                </p>
                <p style={{ margin: '0 0 4px' }}>
                    Die Uniformkontrolle wurde erfolgreich beendet. Der vollständige Bericht ist als Excel-Datei angehängt.
                </p>
                <table role="presentation" width="100%" cellPadding={0} cellSpacing={12} style={{ maxWidth: '700px', borderCollapse: 'separate' }}>
                    <tbody>
                        {[cards.slice(0, 2), cards.slice(2)].map((pair) => (
                            <tr key={pair[0].title}>
                                {pair.map(card => (
                                    <td key={card.title} className="card" width="50%" valign="top" style={{ border: `1px solid ${color.border}` }}>
                                        <OverviewCard card={card} />
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </body>
        </Html>
    )
}

function OverviewCard({ card }: { card: ReturnType<typeof getInspectionReviewOverview>[number] }) {
    const header = { backgroundColor: color.header, borderBottom: `1px solid ${color.border}`, padding: '6px 10px' };
    return (
        <table width="100%" cellPadding={0} cellSpacing={0}>
            <tbody>
                <tr>
                    <th align="left" style={header}>{labels[card.title]}</th>
                    <th align="right" style={header}>{'total' in card && card.total}</th>
                </tr>
                {card.rows.map(row => (
                    <tr key={row.label} style={'sub' in row ? { color: color.secondary } : undefined}>
                        <td style={{ padding: 'sub' in row ? '4px 10px 4px 26px' : '4px 10px' }}>{labels[row.label]}</td>
                        <td align="right" valign="top" style={{ padding: '4px 10px', whiteSpace: 'nowrap' }}>{formatOverviewValue(row)}</td>
                    </tr>
                ))}
            </tbody>
        </table>
    )
}
