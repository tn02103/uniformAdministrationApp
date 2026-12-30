import dayjs from "@/lib/dayjs";
import { InspectionReview } from "@/types/deficiencyTypes";
import { Html } from "@react-email/html";
import { render } from "@react-email/render";
import { generateInspectionReviewXLSX } from "../fileCreations/inspectionReview";
import { getMailAgend } from "./mailagend";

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

function InspectionReviewMailBody(inspreview: InspectionReview) {
    return (
        <Html>
            <h1>Uniformkontrolle: {inspreview.name}</h1>
            <span>Die Uniformkontrolle wurde erfolgreich beendet. <br /></span>
            <table>
                <tr>
                    <th style={{ textAlign: 'right' }}>Name:</th>
                    <td>{inspreview.name}</td>
                </tr>
                <tr>
                    <th style={{ textAlign: 'right' }}>Datum:</th>
                    <td>{dayjs(inspreview.date).format('DD.MM.YYYY')}</td>
                </tr>
                <tr>
                    <th style={{ textAlign: 'right' }}>Startzeit:</th>
                    <td>{dayjs(inspreview.timeStart).format('HH:mm')}</td>
                </tr>
                <tr>
                    <th style={{ textAlign: 'end' }}>Endzeit:</th>
                    <td>{dayjs(inspreview.timeEnd).format('HH:mm')}</td>
                </tr>
                <tr>
                    <th style={{ textAlign: 'end' }}>Kontrolierte VK:</th>
                    <td>{inspreview.cadetsInspected}</td>
                </tr>
                <tr>
                    <th style={{ textAlign: 'end' }}>Nicht erschienen:</th>
                    <td>{inspreview.missingCadets}</td>
                </tr>
                <tr>
                    <th style={{ textAlign: 'end' }}>Abgemeldet:</th>
                    <td>{inspreview.deregisteredCadets}</td>
                </tr>
                <tr>
                    <th style={{ textAlign: 'end' }}>Ausgetreten:</th>
                    <td>{inspreview.resignedCadets}</td>
                </tr>
                <tr>
                    <th style={{ textAlign: 'end' }}>Im Austritt, noch Teile ausgegeben:</th>
                    <td>{inspreview.resignationsWithOpenItems}</td>
                </tr>
                <tr>
                    <th style={{ textAlign: 'end' }}>Aktive Mängel</th>
                    <td>{inspreview.activeDeficiencies}</td>
                </tr>
                <tr>
                    <th style={{ textAlign: 'end' }}>neue Mängel</th>
                    <td>{inspreview.newDeficiencies}</td>
                </tr>
                <tr>
                    <th style={{ textAlign: 'end' }}>gelöste Mängel</th>
                    <td>{inspreview.resolvedDeficiencies}</td>
                </tr>
            </table>
        </Html>
    )
}
