import { getScopedI18n } from "@/lib/locales/config";
import { User } from "@/prisma/client";
import { EmailCodeBox, EmailParagraph, sendEmail } from "./template";

/**
 * Sends the one-time verification code of an email second factor.
 * Throws if sending fails: the login challenge must not continue without the code.
 */
export const sendTokenViaEmail = async (user: User, token: string) => {
    const t = await getScopedI18n("emails.emailToken");
    await sendEmail({
        to: user.email!,
        subject: t("subject"),
        heading: t("heading"),
        icon: "🔑",
        body: (
            <>
                <EmailParagraph>{t("body")}</EmailParagraph>
                <EmailCodeBox code={token} />
                <EmailParagraph>{t("validity")}</EmailParagraph>
            </>
        ),
    });
};
