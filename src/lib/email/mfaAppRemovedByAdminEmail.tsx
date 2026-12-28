import dayjs from "@/lib/dayjs";
import { prisma } from "@/lib/db";
import { getScopedI18n } from "@/lib/locales/config";
import { EmailGreeting, EmailKeyValueTable, EmailParagraph, sendEmail } from "./template";

type MfaAppRemovedByAdminEmailProps = {
    userId: string;
    appName: string;
    adminName: string;
    removedAt: Date;
}

/**
 * Tells the user that an admin removed one of their TOTP apps and that all sessions were ended (#501).
 * Never throws: the app is already removed, a failed notification must not report the action as failed.
 */
export const sendMfaAppRemovedByAdminEmail = async ({ userId, appName, adminName, removedAt }: MfaAppRemovedByAdminEmailProps) => {
    try {
        const user = await prisma.user.findUnique({ where: { id: userId } });
        if (!user) {
            console.error(`sendMfaAppRemovedByAdminEmail: user ${userId} not found, skipping notification`);
            return;
        }

        const t = await getScopedI18n("emails.mfaAppRemovedByAdmin");
        await sendEmail({
            to: user.email,
            subject: t("subject"),
            heading: t("heading"),
            icon: "🔐",
            notice: t("securityNotice"),
            body: (
                <>
                    <EmailGreeting>{t("greeting", { name: user.name })}</EmailGreeting>
                    <EmailParagraph>{t("body")}</EmailParagraph>
                    <EmailKeyValueTable rows={[
                        { label: t("app"), value: appName },
                        { label: t("time"), value: dayjs(removedAt).tz().format("DD.MM.YYYY HH:mm") },
                        { label: t("admin"), value: adminName },
                    ]} />
                    <EmailParagraph>{t("sessionsEnded")}</EmailParagraph>
                </>
            ),
        });
    } catch (error) {
        console.error(`sendMfaAppRemovedByAdminEmail: failed to send email to user ${userId}`, error);
    }
};
