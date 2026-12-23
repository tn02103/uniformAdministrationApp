import { prisma } from "@/lib/db";
import { getScopedI18n } from "@/lib/locales/config";
import { EmailGreeting, EmailParagraph, sendEmail } from "./template";

/** Notifies the user that the password was changed or reset. Throws if sending fails. */
export const sendPasswordChangedEmail = async (userId: string, type: "reset" | "change") => {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
        console.error(`sendPasswordChangedEmail: user ${userId} not found, skipping notification`);
        return;
    }

    const t = await getScopedI18n("emails.passwordChanged");
    try {
        await sendEmail({
            to: user.email,
            subject: t("subject"),
            heading: t(`heading.${type}`),
            icon: "🔐",
            notice: t("securityNotice"),
            body: (
                <>
                    <EmailGreeting>{t("greeting", { name: user.name })}</EmailGreeting>
                    <EmailParagraph>{t(`body.${type}`)}</EmailParagraph>
                </>
            ),
        });
    } catch (error) {
        console.error(`sendPasswordChangedEmail: failed to send email to ${user.email}`, error);
        throw error;
    }
};
