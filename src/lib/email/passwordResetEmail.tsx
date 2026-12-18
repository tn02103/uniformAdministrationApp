import type { DbUser } from "@/lib/db";
import { getScopedI18n } from "@/lib/locales/config";
import { EmailButton, EmailParagraph, sendEmail } from "./template";

/** Sends the link to reset the password. Throws if sending fails. */
export const sendPasswordResetEmail = async (user: DbUser, resetLink: string) => {
    const t = await getScopedI18n("emails.passwordReset");
    try {
        await sendEmail({
            to: user.email,
            subject: t("subject"),
            heading: t("heading"),
            icon: "🔒",
            notice: t("validity"),
            body: (
                <>
                    <EmailParagraph>{t("body")}</EmailParagraph>
                    <EmailButton href={resetLink}>{t("linkText")}</EmailButton>
                </>
            ),
        });
    } catch (error) {
        console.error(`sendPasswordResetEmail: Failed to send email to ${user.email}`, error);
        throw error;
    }
};
