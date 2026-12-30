import dayjs from "@/lib/dayjs";
import { getScopedI18n } from "@/lib/locales/config";
import { InspectionReview } from "@/types/deficiencyTypes";
import { generateInspectionReviewXLSX } from "../fileCreations/inspectionReview";
import { EmailKeyValueTable, EmailParagraph, sendEmail } from "./template";

/**
 * Sends the summary of a finished inspection with the report as XLSX attachment.
 * Never throws: it runs inside the transaction that finishes the inspection, which a failed email must not roll back.
 */
export async function sendInspectionReviewMail(emails: string[], inspreview: InspectionReview) {
    if (emails.length === 0) {
        return;
    }
    try {
        await sendReviewMail(emails, inspreview);
    } catch (error) {
        console.error(`sendInspectionReviewMail: failed to send report for inspection ${inspreview.id}`, error);
    }
}

async function sendReviewMail(emails: string[], inspreview: InspectionReview) {
    const t = await getScopedI18n("emails.inspectionReview");

    const workbook = generateInspectionReviewXLSX(inspreview);
    const buffer = await workbook.xlsx.writeBuffer();
    const date = dayjs(inspreview.date).format("DD.MM.YYYY");

    await sendEmail({
        to: emails,
        subject: t("subject", { name: inspreview.name }),
        heading: t("heading"),
        icon: "📋",
        body: (
            <>
                <EmailParagraph>{t("body", { name: inspreview.name })}</EmailParagraph>
                <EmailKeyValueTable rows={[
                    { label: t("name"), value: inspreview.name },
                    { label: t("date"), value: date },
                    { label: t("timeStart"), value: inspreview.timeStart },
                    { label: t("timeEnd"), value: inspreview.timeEnd },
                    { label: t("cadetsInspected"), value: inspreview.cadetsInspected },
                    { label: t("cadetsMissing"), value: inspreview.activeCadets - inspreview.cadetsInspected - inspreview.deregisteredCadets },
                    { label: t("cadetsDeregistered"), value: inspreview.deregisteredCadets },
                    { label: t("activeDeficiencies"), value: inspreview.activeDeficiencies },
                    { label: t("newDeficiencies"), value: inspreview.newDeficiencies },
                    { label: t("resolvedDeficiencies"), value: inspreview.resolvedDeficiencies },
                ]} />
            </>
        ),
        attachments: [{
            filename: `${inspreview.name}-${date}.xlsx`,
            contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            content: Buffer.from(buffer),
        }],
    });
}
