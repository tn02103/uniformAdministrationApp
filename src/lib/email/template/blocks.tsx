import type { ReactNode } from "react";
import { emailColors, emailFontFamily, paragraphStyle } from "./theme";

/**
 * Building blocks for the content of an email. Use them as children of the layout
 * (via `renderEmail` / `sendEmail`) so every email looks the same.
 * All of them use inline styles and table layout only.
 */

/** Opening line, e.g. "Hello Jane,". */
export function EmailGreeting({ children }: { children: ReactNode }) {
    return <p style={{ ...paragraphStyle, margin: "0 0 12px" }}>{children}</p>;
}

/** A paragraph of body text. */
export function EmailParagraph({ children }: { children: ReactNode }) {
    return <p style={paragraphStyle}>{children}</p>;
}

/** Closing line, e.g. "Your UniformAdmin Team". */
export function EmailSignature({ children }: { children: ReactNode }) {
    return <p style={{ ...paragraphStyle, margin: "24px 0 0" }}>{children}</p>;
}

/**
 * Call-to-action button in an orange-bordered callout.
 * The link is also part of the plain-text version, so it works in clients that do not show HTML.
 */
export function EmailButton({ href, children }: { href: string; children: ReactNode }) {
    return (
        <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} style={{ margin: "8px 0 16px" }}>
            <tbody>
                <tr>
                    <td style={{ backgroundColor: emailColors.surface, borderLeft: `4px solid ${emailColors.accent}`, borderRadius: "0 6px 6px 0", padding: "20px 24px" }}>
                        <a
                            href={href}
                            data-testid="email-button"
                            style={{
                                fontFamily: emailFontFamily,
                                display: "inline-block",
                                backgroundColor: emailColors.accent,
                                color: emailColors.white,
                                fontWeight: "bold",
                                fontSize: "15px",
                                textDecoration: "none",
                                padding: "12px 28px",
                                borderRadius: "6px",
                            }}
                        >
                            {children}
                        </a>
                    </td>
                </tr>
            </tbody>
        </table>
    );
}

/** A code the user has to type in, e.g. a verification code. Shown large and spaced in a callout. */
export function EmailCodeBox({ code }: { code: string }) {
    return (
        <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} style={{ margin: "8px 0 16px" }}>
            <tbody>
                <tr>
                    <td align="center" style={{ backgroundColor: emailColors.surface, borderLeft: `4px solid ${emailColors.accent}`, borderRadius: "0 6px 6px 0", padding: "20px 24px" }}>
                        <span
                            data-testid="email-code"
                            style={{
                                fontFamily: "'Courier New', Courier, monospace",
                                fontSize: "28px",
                                fontWeight: "bold",
                                letterSpacing: "6px",
                                color: emailColors.navy,
                            }}
                        >
                            {code}
                        </span>
                    </td>
                </tr>
            </tbody>
        </table>
    );
}

export type EmailKeyValueRow = {
    label: ReactNode;
    value: ReactNode;
};

/** A two-column table of labels and values, e.g. the key figures of an inspection. */
export function EmailKeyValueTable({ rows }: { rows: EmailKeyValueRow[] }) {
    return (
        <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} data-testid="email-key-value-table" style={{ margin: "8px 0 16px", borderCollapse: "collapse" }}>
            <tbody>
                {rows.map((row, index) => (
                    <tr key={index}>
                        <th align="left" style={{ fontFamily: emailFontFamily, padding: "8px 12px 8px 0", fontSize: "14px", fontWeight: "bold", color: emailColors.textMuted, borderBottom: `1px solid ${emailColors.border}`, width: "50%" }}>
                            {row.label}
                        </th>
                        <td style={{ fontFamily: emailFontFamily, padding: "8px 0", fontSize: "14px", color: emailColors.text, borderBottom: `1px solid ${emailColors.border}` }}>
                            {row.value}
                        </td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}
