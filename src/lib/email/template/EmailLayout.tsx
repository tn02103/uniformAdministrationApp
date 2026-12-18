/* eslint-disable @next/next/no-head-element */
import { Html } from "@react-email/html";
import type { ReactNode } from "react";
import { emailBrandName, emailColors, emailContentWidth, emailFontFamily, outlookExactLineHeight } from "./theme";

export type EmailLayoutProps = {
    /** Language of the email, set as `<html lang>`. */
    locale: string;
    /** Main heading, shown in the navy header. */
    heading: string;
    /** Optional emoji shown in a circle at the right of the header, e.g. "🔒". */
    icon?: string;
    /** Optional preview text: shown by most clients next to the subject in the inbox, hidden in the email itself. */
    preheader?: string;
    /** Optional notice shown in a grey box below the content, e.g. a security hint. Prefixed with ⚠️. */
    notice?: ReactNode;
    /** Localised line in the footer, e.g. "This email was sent automatically." */
    footerNote?: string;
    /** Year shown in the footer. Defaults to the current year. */
    year?: number;
    /** Content of the email, built from the blocks in `./blocks`. */
    children: ReactNode;
};

/**
 * The common frame of every email the app sends: HTML head, navy header with heading and icon,
 * orange accent stripe, white content area, optional notice and navy footer.
 *
 * Uses table layout and inline styles only, so it renders the same in common email clients
 * (Outlook, Gmail, Apple Mail, ...).
 *
 * Usually not used directly: call `renderEmail` or `sendEmail`, which add the locale and the footer note.
 */
export function EmailLayout({ locale, heading, icon, preheader, notice, footerNote, year, children }: EmailLayoutProps) {
    return (
        <Html lang={locale}>
            <head>
                <meta charSet="UTF-8" />
                <meta name="viewport" content="width=device-width, initial-scale=1.0" />
                <title>{heading}</title>
            </head>
            <body style={{ margin: 0, padding: 0, backgroundColor: emailColors.background, fontFamily: emailFontFamily }}>
                {preheader && (
                    <div data-testid="email-preheader" style={{ display: "none", overflow: "hidden", lineHeight: "1px", maxHeight: 0, maxWidth: 0, opacity: 0 }}>
                        {preheader}
                    </div>
                )}
                <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} style={{ fontFamily: emailFontFamily, backgroundColor: emailColors.background, padding: "40px 16px" }}>
                    <tbody>
                        <tr>
                            <td align="center">
                                <table role="presentation" width={emailContentWidth} cellPadding={0} cellSpacing={0} style={{ maxWidth: `${emailContentWidth}px`, width: "100%" }}>
                                    <tbody>
                                        <EmailHeader heading={heading} icon={icon} />

                                        {/* Orange accent stripe */}
                                        <tr>
                                            <td style={{ backgroundColor: emailColors.accent, height: "4px", fontSize: "1px", lineHeight: "4px", ...outlookExactLineHeight }}>&nbsp;</td>
                                        </tr>

                                        {/* White body */}
                                        <tr>
                                            <td data-testid="email-content" style={{ backgroundColor: emailColors.white, padding: "40px 40px 24px" }}>
                                                {children}
                                            </td>
                                        </tr>

                                        {notice && (
                                            <tr>
                                                <td data-testid="email-notice" style={{ backgroundColor: emailColors.surface, padding: "20px 40px", borderTop: `1px solid ${emailColors.border}` }}>
                                                    <p style={{ fontFamily: emailFontFamily, margin: 0, fontSize: "13px", color: emailColors.textMuted, lineHeight: "1.5" }}>
                                                        ⚠️ {notice}
                                                    </p>
                                                </td>
                                            </tr>
                                        )}

                                        <EmailFooter note={footerNote} year={year ?? new Date().getFullYear()} />
                                    </tbody>
                                </table>
                            </td>
                        </tr>
                    </tbody>
                </table>
            </body>
        </Html>
    );
}

function EmailHeader({ heading, icon }: { heading: string; icon?: string }) {
    return (
        <tr>
            <td style={{ backgroundColor: emailColors.navy, padding: "32px 40px 28px", borderRadius: "8px 8px 0 0" }}>
                <table role="presentation" width="100%" cellPadding={0} cellSpacing={0}>
                    <tbody>
                        <tr>
                            <td>
                                <p style={{ fontFamily: emailFontFamily, margin: "0 0 4px", color: emailColors.navyText, fontSize: "12px", textTransform: "uppercase", letterSpacing: "1.5px" }}>
                                    {emailBrandName}
                                </p>
                                <h1 style={{ fontFamily: emailFontFamily, margin: 0, color: emailColors.white, fontSize: "24px", fontWeight: "bold" }}>
                                    {heading}
                                </h1>
                            </td>
                            {icon && (
                                <td align="right" style={{ verticalAlign: "middle", width: "48px" }}>
                                    <div data-testid="email-icon" style={{ width: "48px", height: "48px", backgroundColor: emailColors.navyLight, borderRadius: "50%", fontSize: "22px", lineHeight: "48px", textAlign: "center", ...outlookExactLineHeight }}>
                                        {icon}
                                    </div>
                                </td>
                            )}
                        </tr>
                    </tbody>
                </table>
            </td>
        </tr>
    );
}

function EmailFooter({ note, year }: { note?: string; year: number }) {
    return (
        <tr>
            <td style={{ backgroundColor: emailColors.navy, padding: "16px 40px", borderRadius: "0 0 8px 8px" }}>
                <table role="presentation" width="100%" cellPadding={0} cellSpacing={0}>
                    <tbody>
                        <tr>
                            <td>
                                <p style={{ fontFamily: emailFontFamily, margin: 0, fontSize: "12px", color: emailColors.navyText }}>{emailBrandName}</p>
                            </td>
                            <td align="right">
                                <p data-testid="email-copyright" style={{ fontFamily: emailFontFamily, margin: 0, fontSize: "12px", color: emailColors.navyText }}>© {year}</p>
                            </td>
                        </tr>
                        {note && (
                            <tr>
                                <td colSpan={2} style={{ paddingTop: "8px" }}>
                                    <p data-testid="email-footer-note" style={{ fontFamily: emailFontFamily, margin: 0, fontSize: "11px", color: emailColors.navyText }}>{note}</p>
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </td>
        </tr>
    );
}
