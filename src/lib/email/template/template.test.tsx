import { render as toHtml } from "@react-email/render";
import type { ReactElement } from "react";
import { setEmailTestLocale } from "../../../../vitest/helpers/emailTestI18n";
import { getMailAgend } from "../mailagend";
import { EmailButton, EmailCodeBox, EmailGreeting, EmailKeyValueTable, EmailLayout, EmailParagraph, EmailSignature, renderEmail, sendEmail } from "./index";

vi.mock("@/lib/locales/config", async () => (await import("../../../../vitest/helpers/emailTestI18n")).emailTestI18n);

const sendMail = vi.fn();
vi.mock("../mailagend", () => ({
    getMailAgend: vi.fn(() => ({ sendMail })),
}));

const toDocument = (html: string) => new DOMParser().parseFromString(html, "text/html");
const toEmailDocument = async (element: ReactElement) => toDocument(await toHtml(element));
const byTestId = (doc: Document, id: string) => doc.querySelector(`[data-testid="${id}"]`);

describe("EmailLayout", () => {
    it("renders the full frame with heading, icon, preheader, notice, footer and content", async () => {
        const html = await toHtml(
            <EmailLayout locale="en" heading="Test heading" icon="🔒" preheader="Preview text" notice="Be careful" footerNote="Sent automatically" year={2030}>
                <p>Content</p>
            </EmailLayout>
        );
        const doc = toDocument(html);

        expect(html.startsWith("<!DOCTYPE html")).toBe(true);
        expect(doc.documentElement.getAttribute("lang")).toBe("en");
        expect(doc.querySelector('meta[charset="UTF-8"]')).not.toBeNull();
        expect(doc.querySelector('meta[name="viewport"]')).not.toBeNull();
        expect(doc.title).toBe("Test heading");
        expect(doc.querySelector("h1")?.textContent).toBe("Test heading");
        expect(byTestId(doc, "email-icon")?.textContent).toBe("🔒");
        expect(byTestId(doc, "email-preheader")?.textContent).toBe("Preview text");
        expect(byTestId(doc, "email-notice")?.textContent).toContain("Be careful");
        expect(byTestId(doc, "email-content")?.textContent).toBe("Content");
        expect(byTestId(doc, "email-footer-note")?.textContent).toBe("Sent automatically");
        expect(byTestId(doc, "email-copyright")?.textContent).toBe("© 2030");
    });

    it("uses table layout and inline styles only", async () => {
        const html = await toHtml(<EmailLayout locale="de" heading="H"><p>Content</p></EmailLayout>);
        const doc = toDocument(html);

        expect(doc.querySelector("style")).toBeNull();
        expect(doc.querySelector('link[rel="stylesheet"]')).toBeNull();
        expect(doc.querySelectorAll('table[role="presentation"]').length).toBeGreaterThan(0);
        expect(doc.body.getAttribute("style")).toContain("font-family");
    });

    it("sets the font on every text element, so it survives clients that remove <body>", async () => {
        const doc = await toEmailDocument(
            <EmailLayout locale="de" heading="H" icon="🔒" notice="N" footerNote="F">
                <EmailGreeting>G</EmailGreeting>
                <EmailParagraph>P</EmailParagraph>
                <EmailSignature>S</EmailSignature>
                <EmailButton href="https://example.com">B</EmailButton>
                <EmailKeyValueTable rows={[{ label: "L", value: "V" }]} />
            </EmailLayout>
        );
        const textElements = Array.from(doc.body.querySelectorAll("p, h1, a, th, [data-testid='email-key-value-table'] td"));

        expect(textElements.length).toBeGreaterThan(10);
        textElements.forEach(element => expect(element.getAttribute("style")).toContain("font-family:Arial"));
        expect(doc.body.querySelector("table")?.getAttribute("style")).toContain("font-family:Arial");
    });

    it("sets the Outlook line-height rule on pixel line-heights", async () => {
        const html = await toHtml(<EmailLayout locale="de" heading="H" icon="🔒"><p>Content</p></EmailLayout>);
        const doc = toDocument(html);

        expect(byTestId(doc, "email-icon")?.getAttribute("style")).toContain("mso-line-height-rule:exactly");
        expect(html.match(/mso-line-height-rule:exactly/g)).toHaveLength(2);
    });

    it("omits optional parts and shows the current year", async () => {
        const doc = await toEmailDocument(<EmailLayout locale="de" heading="H"><p>Content</p></EmailLayout>);

        expect(doc.documentElement.getAttribute("lang")).toBe("de");
        expect(byTestId(doc, "email-icon")).toBeNull();
        expect(byTestId(doc, "email-preheader")).toBeNull();
        expect(byTestId(doc, "email-notice")).toBeNull();
        expect(byTestId(doc, "email-footer-note")).toBeNull();
        expect(byTestId(doc, "email-copyright")?.textContent).toBe(`© ${new Date().getFullYear()}`);
    });
});

describe("email blocks", () => {
    it("renders greeting, paragraph and signature as paragraphs", async () => {
        const doc = await toEmailDocument(
            <div>
                <EmailGreeting>Hello Jane,</EmailGreeting>
                <EmailParagraph>Body text</EmailParagraph>
                <EmailSignature>Your team</EmailSignature>
            </div>
        );
        const paragraphs = Array.from(doc.querySelectorAll("p")).map(p => p.textContent);
        expect(paragraphs).toEqual(["Hello Jane,", "Body text", "Your team"]);
    });

    it("renders a button with link", async () => {
        const doc = await toEmailDocument(<EmailButton href="https://example.com/reset?token=abc">Reset</EmailButton>);
        const button = byTestId(doc, "email-button");
        expect(button?.tagName).toBe("A");
        expect(button?.getAttribute("href")).toBe("https://example.com/reset?token=abc");
        expect(button?.textContent).toBe("Reset");
    });

    it("renders a code box", async () => {
        const doc = await toEmailDocument(<EmailCodeBox code="123456" />);
        expect(byTestId(doc, "email-code")?.textContent).toBe("123456");
    });

    it("renders a key-value table", async () => {
        const doc = await toEmailDocument(
            <EmailKeyValueTable rows={[{ label: "Name", value: "Spring" }, { label: "Count", value: 0 }]} />
        );
        const rows = Array.from(byTestId(doc, "email-key-value-table")!.querySelectorAll("tr"))
            .map(tr => [tr.querySelector("th")?.textContent, tr.querySelector("td")?.textContent]);
        expect(rows).toEqual([["Name", "Spring"], ["Count", "0"]]);
    });
});

describe("renderEmail", () => {
    it.each([
        ["de", "Diese E-Mail wurde automatisch versendet"],
        ["en", "This email was sent automatically"],
    ] as const)("renders the layout in the current locale (%s)", async (locale, footerNote) => {
        setEmailTestLocale(locale);
        const { html, text } = await renderEmail({
            heading: "Heading",
            notice: "Notice",
            body: <EmailParagraph>Body text</EmailParagraph>,
        });
        const doc = toDocument(html);

        expect(doc.documentElement.getAttribute("lang")).toBe(locale);
        expect(byTestId(doc, "email-footer-note")?.textContent).toContain(footerNote);
        expect(text.toLowerCase()).toContain("heading");
        expect(text).toContain("Body text");
        expect(text).toContain("Notice");
        expect(text).not.toContain("<");
    });
});

describe("sendEmail", () => {
    beforeEach(() => {
        setEmailTestLocale("de");
        sendMail.mockReset();
    });

    it("sends html and text to the recipients", async () => {
        const attachments = [{ filename: "a.txt", content: "a" }];
        await sendEmail({
            to: ["a@example.com", "b@example.com"],
            subject: "Subject",
            heading: "Heading",
            body: <EmailButton href="https://example.com">Click</EmailButton>,
            attachments,
        });

        expect(getMailAgend).toHaveBeenCalled();
        expect(sendMail).toHaveBeenCalledTimes(1);
        const options = sendMail.mock.calls[0][0];
        expect(options.to).toEqual(["a@example.com", "b@example.com"]);
        expect(options.subject).toBe("Subject");
        expect(options.attachments).toBe(attachments);
        expect(options.html).toContain('href="https://example.com"');
        expect(options.text).toContain("https://example.com");
    });

    it("throws if sending fails", async () => {
        sendMail.mockRejectedValueOnce(new Error("SMTP down"));
        await expect(sendEmail({ to: "a@example.com", subject: "S", heading: "H", body: null })).rejects.toThrow("SMTP down");
    });
});
