import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { getScopedI18n } from "@/lib/locales/config";
import { EmailGreeting, EmailParagraph, EmailSignature, sendEmail } from "./template";

/** Notifies the blocked user and the administrators of the organisation. Never throws. */
export const sendUserBlockedEmail = async (userId: string) => {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        include: { organisation: true }
    });
    if (!user) {
        console.error(`sendUserBlockedEmail: User with id ${userId} not found`);
        return;
    }
    const administrators = await prisma.user.findMany({
        where: {
            organisationId: user.organisationId,
            role: { in: [AuthRole.admin] },
        }
    });

    const t = await getScopedI18n("emails.userBlocked");

    try {
        await sendEmail({
            to: user.email,
            subject: t("user.subject"),
            heading: t("user.heading"),
            icon: "🔒",
            body: (
                <>
                    <EmailGreeting>{t("user.line1", { name: user.name })}</EmailGreeting>
                    <EmailParagraph>{t("user.line2")}</EmailParagraph>
                    <EmailParagraph>{t("user.line3")}</EmailParagraph>
                    <EmailSignature>{t("user.closing")}</EmailSignature>
                </>
            ),
        });
    } catch (error) {
        console.error(`sendUserBlockedEmail: Failed to send email to user ${user.email}`, error);
    }

    if (administrators.length === 0) {
        return;
    }
    try {
        await sendEmail({
            to: administrators.map(a => a.email),
            subject: t("administrator.subject", { name: user.name }),
            heading: t("administrator.heading"),
            icon: "🔒",
            body: (
                <>
                    <EmailGreeting>{t("administrator.line1")}</EmailGreeting>
                    <EmailParagraph>{t("administrator.line2", { name: user.name })}</EmailParagraph>
                    <EmailParagraph>{t("administrator.line3")}</EmailParagraph>
                    <EmailSignature>{t("administrator.closing")}</EmailSignature>
                </>
            ),
        });
    } catch (error) {
        console.error(`sendUserBlockedEmail: Failed to send email to administrators`, error);
    }
};
