/**
 * Colours and shared inline styles of the email template.
 *
 * Email clients ignore stylesheets and most modern CSS, so every style is applied inline
 * and the layout is built from tables. Keep new styles in this file so all emails stay consistent.
 */
export const emailColors = {
    background: "#eef1f7",
    navy: "#01153e",
    navyLight: "#2C4B8A",
    navyText: "#9dbdff",
    accent: "#FF5E0E",
    white: "#ffffff",
    surface: "#f8f9fc",
    border: "#e5e7eb",
    text: "#333333",
    textMuted: "#555555",
} as const;

export const emailFontFamily = "Arial, Helvetica, sans-serif";

/** Brand name shown in the header and the footer. */
export const emailBrandName = "UniformAdmin";

/** Width of the content column in pixels. */
export const emailContentWidth = 580;

export const paragraphStyle = {
    margin: "0 0 16px",
    fontSize: "15px",
    lineHeight: "1.6",
    color: emailColors.text,
} as const;
