import { getCurrentLocale, getScopedI18n } from "@/lib/locales/config";
import { render } from "@react-email/render";
import type { SendMailOptions } from "nodemailer";
import type { ReactNode } from "react";
import { getMailAgend } from "../mailagend";
import { EmailLayout } from "./EmailLayout";

/** What an email has to provide: everything else (frame, styling, locale, footer) comes from the template. */
export type EmailContent = {
    /** Main heading, shown in the header. */
    heading: string;
    /** Optional emoji shown in the header, e.g. "🔒". */
    icon?: string;
    /** Optional preview text shown in the inbox next to the subject. */
    preheader?: string;
    /** Optional notice below the content, e.g. a security hint. */
    notice?: ReactNode;
    /** The content, built from the blocks in `./blocks`. */
    body: ReactNode;
};

export type RenderedEmail = {
    html: string;
    /** Plain-text version for clients that do not show HTML (and for better spam scores). */
    text: string;
};

/**
 * Renders the content into the shared layout, in the locale of the current request.
 * Returns the HTML and a plain-text version.
 */
export async function renderEmail(content: EmailContent): Promise<RenderedEmail> {
    const locale = await getCurrentLocale();
    const t = await getScopedI18n("emails.layout");

    const element = (
        <EmailLayout
            locale={locale}
            heading={content.heading}
            icon={content.icon}
            preheader={content.preheader}
            notice={content.notice}
            footerNote={t("footerNote")}
        >
            {content.body}
        </EmailLayout>
    );

    const [html, text] = await Promise.all([
        render(element),
        render(element, { plainText: true }),
    ]);
    return { html, text };
}

export type SendEmailOptions = EmailContent & {
    to: string | string[];
    subject: string;
    attachments?: SendMailOptions["attachments"];
};

/**
 * Renders the content into the shared layout and sends it.
 * Throws if sending fails: the caller decides whether a failed email is an error or only logged.
 */
export async function sendEmail({ to, subject, attachments, ...content }: SendEmailOptions): Promise<void> {
    const { html, text } = await renderEmail(content);
    await getMailAgend().sendMail({ to, subject, html, text, attachments });
}
