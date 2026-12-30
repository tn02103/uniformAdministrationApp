import { prisma } from "@/lib/db";
import { getScopedI18n } from "@/lib/locales/config";
import { EmailGreeting, EmailParagraph, sendEmail } from "./template";

/**
 * "Password compromised?" notice (#755): sent when the password of a login was correct but the second factor
 * failed (challenge burned after too many wrong codes, or challenge-creation limit reached).
 * Never throws: a failed notification must not change the login response.
 */
export const sendPasswordCompromisedEmail = async (userId: string) => {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
        console.error(`sendPasswordCompromisedEmail: user ${userId} not found, skipping notification`);
        return;
    }

    const t = await getScopedI18n("emails.passwordCompromised");
    try {
        await sendEmail({
            to: user.email,
            subject: t("subject"),
            heading: t("heading"),
            icon: "⚠️",
            notice: t("securityNotice"),
            body: (
                <>
                    <EmailGreeting>{t("greeting", { name: user.name })}</EmailGreeting>
                    <EmailParagraph>{t("body")}</EmailParagraph>
                </>
            ),
        });
    } catch (error) {
        console.error(`sendPasswordCompromisedEmail: failed to send email to user ${userId}`, error);
    }
};
