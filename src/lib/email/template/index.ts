/**
 * Shared email template: every email the app sends uses this layout.
 *
 * ## Adding a new email
 * 1. Add the texts to `emails.<yourEmail>` in `public/locales/de.ts` and `public/locales/en.ts`.
 * 2. Create `src/lib/email/<yourEmail>.tsx` with a `send...` function that calls `sendEmail`
 *    and only provides the subject and the content:
 *
 * ```tsx
 * export const sendExampleEmail = async (user: User) => {
 *     const t = await getScopedI18n("emails.example");
 *     try {
 *         await sendEmail({
 *             to: user.email,
 *             subject: t("subject"),
 *             heading: t("heading"),
 *             icon: "🔐",
 *             notice: t("securityNotice"),
 *             body: (
 *                 <>
 *                     <EmailGreeting>{t("greeting", { name: user.name })}</EmailGreeting>
 *                     <EmailParagraph>{t("body")}</EmailParagraph>
 *                 </>
 *             ),
 *         });
 *     } catch (error) {
 *         console.error("sendExampleEmail: failed to send email", error);
 *     }
 * };
 * ```
 * 3. Add a no-op stub to `vitest/helpers/emailStubs.ts` and an alias for the file in
 *    `vitest.dal-unit.config.ts` / `vitest.dal-integration.config.ts` if a DAL function sends it.
 * 4. Add a test case to `src/lib/email/emails.test.tsx` that renders it in German and English.
 *
 * Use only the blocks below for content, and inline styles from `./theme` if you need more.
 * Never build an own HTML frame (`<Html>`, `<head>`, `<body>`).
 */
export { EmailLayout, type EmailLayoutProps } from "./EmailLayout";
export { EmailButton, EmailCodeBox, EmailGreeting, EmailKeyValueTable, EmailParagraph, EmailSignature, type EmailKeyValueRow } from "./blocks";
export { renderEmail, sendEmail, type EmailContent, type RenderedEmail, type SendEmailOptions } from "./renderEmail";
