import dayjs from "@/lib/dayjs";
import { prisma } from "@/lib/db";
import { getScopedI18n } from "@/lib/locales/config";
import { EmailKeyValueTable, EmailParagraph, sendEmail } from "./template";

export type RefreshTokenReuseConfirmedEmailProps = {
    userId: string;
    tokenFamilyId: string;
    /**
     * successorUsed: a rotated token was presented although its successor was already used for a refresh.
     * escalation: a token of a family revoked as REUSE_SUSPECTED was presented (the second holder showed up).
     */
    trigger: "successorUsed" | "escalation";
    detectedAt: Date;
};

/**
 * Notifies the developers (DEVELOPER_NOTIFICATION_EMAILS, comma separated) about a confirmed refresh token reuse (#494).
 * Sent at most once per token family by the caller. The user is not notified. Does nothing if no address is configured.
 * Never throws.
 */
export const sendRefreshTokenReuseConfirmedEmail = async (props: RefreshTokenReuseConfirmedEmailProps): Promise<void> => {
    const { userId, tokenFamilyId, trigger, detectedAt } = props;
    const recipients = process.env.DEVELOPER_NOTIFICATION_EMAILS?.split(",").map(x => x.trim()).filter(Boolean);
    if (!recipients?.length) {
        return;
    }

    try {
        const user = await prisma.user.findUnique({
            where: { id: userId },
            include: { organisation: true },
        });
        const t = await getScopedI18n("emails.refreshTokenReuseConfirmed");
        await sendEmail({
            to: recipients,
            subject: t("subject"),
            heading: t("heading"),
            icon: "🚨",
            body: (
                <>
                    <EmailParagraph>{t("line1")}</EmailParagraph>
                    <EmailKeyValueTable rows={[
                        { label: t("user"), value: user ? `${user.email} (${user.id})` : userId },
                        { label: t("organisation"), value: user ? user.organisation.acronym : "-" },
                        { label: t("tokenFamily"), value: tokenFamilyId },
                        { label: t("trigger"), value: t(`triggers.${trigger}`) },
                        { label: t("time"), value: dayjs(detectedAt).tz().format("DD.MM.YYYY HH:mm:ss") },
                    ]} />
                    <EmailParagraph>{t("line2")}</EmailParagraph>
                    <EmailParagraph>{t("line3")}</EmailParagraph>
                </>
            ),
        });
    } catch (error) {
        console.error("sendRefreshTokenReuseConfirmedEmail: failed to send email to developers", error);
    }
};
