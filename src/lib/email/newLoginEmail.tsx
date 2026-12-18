import type { UserAgent } from "@/dal/auth/helper";
import dayjs from "@/lib/dayjs";
import { prisma } from "@/lib/db";
import { getScopedI18n } from "@/lib/locales/config";
import { EmailGreeting, EmailKeyValueTable, EmailParagraph, sendEmail } from "./template";

type NewLoginEmailProps = {
    userId: string;
    loginAt: Date;
    agent: UserAgent;
    ipAddress: string;
}

/**
 * "New login" notice (#509): sent when a login creates a new device (unknown browser for this user).
 * Shows time, browser / OS and IP address of the login.
 * Never throws: a failed notification must not change the login response.
 */
export const sendNewLoginEmail = async ({ userId, loginAt, agent, ipAddress }: NewLoginEmailProps) => {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
        console.error(`sendNewLoginEmail: user ${userId} not found, skipping notification`);
        return;
    }

    const t = await getScopedI18n("emails.newLogin");
    const unknown = t("unknown");
    const browser = [agent.browser?.name, agent.browser?.version].filter(Boolean).join(" ") || unknown;
    const os = [agent.os?.name, agent.os?.version].filter(Boolean).join(" ") || unknown;

    try {
        await sendEmail({
            to: user.email,
            subject: t("subject"),
            heading: t("heading"),
            icon: "🔑",
            notice: t("securityNotice"),
            body: (
                <>
                    <EmailGreeting>{t("greeting", { name: user.name })}</EmailGreeting>
                    <EmailParagraph>{t("body")}</EmailParagraph>
                    <EmailKeyValueTable rows={[
                        { label: t("time"), value: dayjs(loginAt).tz().format("DD.MM.YYYY HH:mm") },
                        { label: t("browser"), value: browser },
                        { label: t("os"), value: os },
                        { label: t("ipAddress"), value: ipAddress },
                    ]} />
                    <EmailParagraph>{t("ifNotYou")}</EmailParagraph>
                </>
            ),
        });
    } catch (error) {
        console.error(`sendNewLoginEmail: failed to send email to user ${userId}`, error);
    }
};
