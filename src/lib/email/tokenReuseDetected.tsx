import { prisma } from "@/lib/db";
import { getScopedI18n } from "@/lib/locales/config";
import { EmailGreeting, EmailKeyValueTable, EmailParagraph, EmailSignature, sendEmail } from "./template";

/**
 * Notifies about a reused refresh token: the user (only in high-certainty scenarios) and the developers
 * (always, if DEVELOPER_NOTIFICATION_EMAILS is set). Never throws.
 */
export const sendTokenReuseDetectedEmail = async (userId: string, sendUserEmail: boolean = true) => {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        include: { organisation: true }
    });
    if (!user) {
        console.error(`sendTokenReuseDetectedEmail: User with id ${userId} not found`);
        return;
    }

    const t = await getScopedI18n("emails.tokenReuseDetected");

    // Send user email only if requested (high-certainty scenarios)
    if (sendUserEmail) {
        try {
            await sendEmail({
                to: user.email,
                subject: t("subject"),
                heading: t("heading"),
                icon: "🚨",
                notice: t("line4"),
                body: (
                    <>
                        <EmailGreeting>{t("greeting", { name: user.name })}</EmailGreeting>
                        <EmailParagraph>{t("line1")}</EmailParagraph>
                        <EmailParagraph>{t("line2")}</EmailParagraph>
                        <EmailParagraph>{t("line3")}</EmailParagraph>
                        <EmailSignature>{t("closing")}</EmailSignature>
                    </>
                ),
            });
        } catch (error) {
            console.error(`sendTokenReuseDetectedEmail: Failed to send email to user ${user.email}`, error);
        }
    }

    // Always send developer notification
    if (process.env.DEVELOPER_NOTIFICATION_EMAILS) {
        try {
            await sendEmail({
                to: process.env.DEVELOPER_NOTIFICATION_EMAILS.split(","),
                subject: t("developerSubject"),
                heading: t("developer.heading"),
                icon: "🚨",
                body: (
                    <>
                        <EmailParagraph>{t("developer.line1", { userEmail: user.email })}</EmailParagraph>
                        <EmailParagraph>{t("developer.line2")}</EmailParagraph>
                        <EmailKeyValueTable rows={[{
                            label: t("developer.notificationLabel"),
                            value: sendUserEmail ? t("developer.yes") : t("developer.no"),
                        }]} />
                        <EmailParagraph>{t("developer.line4")}</EmailParagraph>
                    </>
                ),
            });
        } catch (error) {
            console.error(`sendTokenReuseDetectedEmail: Failed to send email to developers`, error);
        }
    }
};
