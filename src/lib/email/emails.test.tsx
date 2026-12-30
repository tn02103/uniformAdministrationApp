/**
 * Renders every email of the app in German and English through the shared template
 * and checks recipients, subject, layout and content.
 */
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { InspectionReview } from "@/types/deficiencyTypes";
import { EmailTestLocale, setEmailTestLocale, translate } from "../../../vitest/helpers/emailTestI18n";
import { sendTokenViaEmail } from "./emailToken";
import { sendInspectionReviewMail } from "./inspectionReview";
import { sendMfaAppRemovedByAdminEmail } from "./mfaAppRemovedByAdminEmail";
import { sendPasswordChangedEmail } from "./passwordChangedEmail";
import { sendPasswordCompromisedEmail } from "./passwordCompromisedEmail";
import { sendPasswordResetEmail } from "./passwordResetEmail";
import { sendRefreshTokenReuseConfirmedEmail } from "./refreshTokenReuseConfirmed";
import { sendUserBlockedEmail } from "./userBlockedEmail";

vi.mock("@/lib/locales/config", async () => (await import("../../../vitest/helpers/emailTestI18n")).emailTestI18n);

const sendMail = vi.fn();
vi.mock("./mailagend", () => ({
    getMailAgend: () => ({ sendMail }),
}));

vi.mock("@/lib/db", () => ({
    prisma: {
        user: {
            findUnique: vi.fn(),
            findMany: vi.fn(),
        },
    },
}));

vi.mock("../fileCreations/inspectionReview", () => ({
    generateInspectionReviewXLSX: () => ({ xlsx: { writeBuffer: async () => new ArrayBuffer(8) } }),
}));

type SentMail = { to: string | string[]; subject: string; html: string; text: string; attachments?: { filename: string }[] };

const user = { id: "user-1", name: "Jane Doe", email: "jane@example.com", organisationId: "org-1" };
const admins = [{ email: "admin1@example.com" }, { email: "admin2@example.com" }];

const sentMails = () => sendMail.mock.calls.map(call => call[0] as SentMail);
const toDocument = (html: string) => new DOMParser().parseFromString(html, "text/html");
const contentText = (html: string) => toDocument(html).querySelector('[data-testid="email-content"]')?.textContent ?? "";
const noticeText = (html: string) => toDocument(html).querySelector('[data-testid="email-notice"]')?.textContent ?? "";

/** Checks that the email uses the shared layout in the given locale. */
const expectSharedLayout = (mail: SentMail, locale: EmailTestLocale, heading: string) => {
    const doc = toDocument(mail.html);
    expect(doc.documentElement.getAttribute("lang")).toBe(locale);
    expect(doc.querySelector("h1")?.textContent).toBe(heading);
    expect(doc.querySelector('[data-testid="email-footer-note"]')?.textContent).toBe(translate(locale, "emails.layout.footerNote"));
    expect(mail.text.length).toBeGreaterThan(0);
};

describe.each(["de", "en"] as const)("emails in locale %s", (locale) => {
    const tr = (key: string, params?: Record<string, unknown>) => translate(locale, key, params);

    beforeEach(() => {
        setEmailTestLocale(locale);
        sendMail.mockReset();
        vi.mocked(prisma.user.findUnique).mockResolvedValue(user as never);
        vi.mocked(prisma.user.findMany).mockResolvedValue(admins as never);
    });

    it("verification code", async () => {
        await sendTokenViaEmail(user as never, "482913");

        const [mail] = sentMails();
        expect(mail.to).toBe(user.email);
        expect(mail.subject).toBe(tr("emails.emailToken.subject"));
        expectSharedLayout(mail, locale, tr("emails.emailToken.heading"));
        expect(toDocument(mail.html).querySelector('[data-testid="email-code"]')?.textContent).toBe("482913");
        expect(contentText(mail.html)).toContain(tr("emails.emailToken.validity"));
        expect(mail.text).toContain("482913");
    });

    it("password reset", async () => {
        const link = "https://app.example.com/reset?token=abc";
        await sendPasswordResetEmail(user as never, link);

        const [mail] = sentMails();
        expect(mail.to).toBe(user.email);
        expect(mail.subject).toBe(tr("emails.passwordReset.subject"));
        expectSharedLayout(mail, locale, tr("emails.passwordReset.heading"));
        const button = toDocument(mail.html).querySelector('[data-testid="email-button"]');
        expect(button?.getAttribute("href")).toBe(link);
        expect(button?.textContent).toBe(tr("emails.passwordReset.linkText"));
        expect(noticeText(mail.html)).toContain(tr("emails.passwordReset.validity"));
        expect(mail.text).toContain(link);
    });

    it.each(["reset", "change"] as const)("password changed (%s)", async (type) => {
        await sendPasswordChangedEmail(user.id, type);

        const [mail] = sentMails();
        expect(mail.to).toBe(user.email);
        expect(mail.subject).toBe(tr("emails.passwordChanged.subject"));
        expectSharedLayout(mail, locale, tr(`emails.passwordChanged.heading.${type}`));
        expect(contentText(mail.html)).toContain(tr("emails.passwordChanged.greeting", { name: user.name }));
        expect(contentText(mail.html)).toContain(tr(`emails.passwordChanged.body.${type}`));
        expect(noticeText(mail.html)).toContain(tr("emails.passwordChanged.securityNotice"));
    });

    it("password compromised", async () => {
        await sendPasswordCompromisedEmail(user.id);

        const [mail] = sentMails();
        expect(mail.to).toBe(user.email);
        expect(mail.subject).toBe(tr("emails.passwordCompromised.subject"));
        expectSharedLayout(mail, locale, tr("emails.passwordCompromised.heading"));
        expect(contentText(mail.html)).toContain(tr("emails.passwordCompromised.greeting", { name: user.name }));
        expect(contentText(mail.html)).toContain(tr("emails.passwordCompromised.body"));
        expect(noticeText(mail.html)).toContain(tr("emails.passwordCompromised.securityNotice"));
    });

    it("MFA app removed by an admin", async () => {
        await sendMfaAppRemovedByAdminEmail({
            userId: user.id, appName: "Work phone", adminName: "Ada Admin", removedAt: new Date("2026-12-20T10:00:00Z"),
        });

        const [mail] = sentMails();
        expect(mail.to).toBe(user.email);
        expect(mail.subject).toBe(tr("emails.mfaAppRemovedByAdmin.subject"));
        expectSharedLayout(mail, locale, tr("emails.mfaAppRemovedByAdmin.heading"));
        const content = contentText(mail.html);
        expect(content).toContain(tr("emails.mfaAppRemovedByAdmin.greeting", { name: user.name }));
        expect(content).toContain("Work phone");
        expect(content).toContain("20.12.2026 11:00"); // Europe/Berlin
        expect(content).toContain("Ada Admin");
        expect(content).toContain(tr("emails.mfaAppRemovedByAdmin.sessionsEnded"));
        expect(noticeText(mail.html)).toContain(tr("emails.mfaAppRemovedByAdmin.securityNotice"));
    });

    describe("refresh token reuse confirmed (developers only)", () => {
        const props = {
            userId: user.id,
            tokenFamilyId: "family-1",
            trigger: "successorUsed" as const,
            detectedAt: new Date("2026-12-20T10:00:00Z"),
        };

        beforeEach(() => {
            vi.mocked(prisma.user.findUnique).mockResolvedValue(
                { ...user, organisation: { acronym: "ORG" } } as unknown as Awaited<ReturnType<typeof prisma.user.findUnique>>
            );
        });
        afterEach(() => {
            vi.unstubAllEnvs();
        });

        it.each(["successorUsed", "escalation"] as const)("sends the developer email (trigger %s)", async (trigger) => {
            vi.stubEnv("DEVELOPER_NOTIFICATION_EMAILS", "dev1@example.com, dev2@example.com");
            await sendRefreshTokenReuseConfirmedEmail({ ...props, trigger });

            expect(sendMail).toHaveBeenCalledTimes(1);
            const [mail] = sentMails();
            expect(mail.to).toEqual(["dev1@example.com", "dev2@example.com"]);
            expect(mail.subject).toBe(tr("emails.refreshTokenReuseConfirmed.subject"));
            expectSharedLayout(mail, locale, tr("emails.refreshTokenReuseConfirmed.heading"));
            const content = contentText(mail.html);
            expect(content).toContain(tr("emails.refreshTokenReuseConfirmed.line1"));
            expect(content).toContain(user.email);
            expect(content).toContain("ORG");
            expect(content).toContain("family-1");
            expect(content).toContain(tr(`emails.refreshTokenReuseConfirmed.triggers.${trigger}`));
            expect(content).toContain(tr("emails.refreshTokenReuseConfirmed.line2"));
        });

        it("sends nothing to the user", async () => {
            vi.stubEnv("DEVELOPER_NOTIFICATION_EMAILS", "dev1@example.com");
            await sendRefreshTokenReuseConfirmedEmail(props);

            expect(sentMails().map(m => m.to)).toEqual([["dev1@example.com"]]);
        });

        it("sends nothing if no developer address is configured", async () => {
            vi.stubEnv("DEVELOPER_NOTIFICATION_EMAILS", "");
            await sendRefreshTokenReuseConfirmedEmail(props);

            expect(sendMail).not.toHaveBeenCalled();
        });
    });

    it("user blocked (user and administrators)", async () => {
        await sendUserBlockedEmail(user.id);

        // Only the administrators of the blocked user's own organisation are notified
        expect(prisma.user.findMany).toHaveBeenCalledWith({
            where: { organisationId: user.organisationId, role: { in: [AuthRole.admin] } },
        });

        const [userMail, adminMail] = sentMails();
        expect(userMail.to).toBe(user.email);
        expect(userMail.subject).toBe(tr("emails.userBlocked.user.subject"));
        expectSharedLayout(userMail, locale, tr("emails.userBlocked.user.heading"));
        expect(contentText(userMail.html)).toContain(tr("emails.userBlocked.user.line1", { name: user.name }));
        expect(contentText(userMail.html)).toContain(tr("emails.userBlocked.user.line3"));

        expect(adminMail.to).toEqual(admins.map(a => a.email));
        expect(adminMail.subject).toBe(tr("emails.userBlocked.administrator.subject", { name: user.name }));
        expectSharedLayout(adminMail, locale, tr("emails.userBlocked.administrator.heading"));
        expect(contentText(adminMail.html)).toContain(tr("emails.userBlocked.administrator.line2", { name: user.name }));
        expect(contentText(adminMail.html)).toContain(tr("emails.userBlocked.administrator.line3"));
    });

    it("inspection review", async () => {
        const review = {
            id: "insp-1",
            name: "Spring inspection",
            date: "2026-03-14",
            timeStart: "09:00",
            timeEnd: "11:30",
            activeCadets: 20,
            cadetsInspected: 15,
            deregisteredCadets: 3,
            activeDeficiencies: 7,
            newDeficiencies: 4,
            resolvedDeficiencies: 2,
            cadetList: [],
            activeDeficiencyList: [],
        } satisfies InspectionReview;
        await sendInspectionReviewMail(["report@example.com"], review);

        const [mail] = sentMails();
        expect(mail.to).toEqual(["report@example.com"]);
        expect(mail.subject).toBe(tr("emails.inspectionReview.subject", { name: review.name }));
        expectSharedLayout(mail, locale, tr("emails.inspectionReview.heading"));
        expect(mail.attachments?.[0].filename).toBe("Spring inspection-14.03.2026.xlsx");

        const rows = Array.from(toDocument(mail.html).querySelectorAll('[data-testid="email-key-value-table"] tr'))
            .map(row => [row.querySelector("th")?.textContent, row.querySelector("td")?.textContent]);
        expect(rows).toEqual([
            [tr("emails.inspectionReview.name"), "Spring inspection"],
            [tr("emails.inspectionReview.date"), "14.03.2026"],
            [tr("emails.inspectionReview.timeStart"), "09:00"],
            [tr("emails.inspectionReview.timeEnd"), "11:30"],
            [tr("emails.inspectionReview.cadetsInspected"), "15"],
            [tr("emails.inspectionReview.cadetsMissing"), "2"],
            [tr("emails.inspectionReview.cadetsDeregistered"), "3"],
            [tr("emails.inspectionReview.activeDeficiencies"), "7"],
            [tr("emails.inspectionReview.newDeficiencies"), "4"],
            [tr("emails.inspectionReview.resolvedDeficiencies"), "2"],
        ]);
    });
});

describe("error handling", () => {
    beforeEach(() => {
        setEmailTestLocale("de");
        sendMail.mockReset();
        vi.mocked(prisma.user.findUnique).mockResolvedValue(user as never);
        vi.mocked(prisma.user.findMany).mockResolvedValue([] as never);
        vi.spyOn(console, "error").mockImplementation(() => { });
    });

    afterEach(() => {
        vi.mocked(console.error).mockRestore();
    });

    it("password reset and changed emails rethrow send errors", async () => {
        sendMail.mockRejectedValue(new Error("SMTP down"));
        await expect(sendPasswordResetEmail(user as never, "https://x")).rejects.toThrow("SMTP down");
        await expect(sendPasswordChangedEmail(user.id, "change")).rejects.toThrow("SMTP down");
    });

    it("notification emails never throw", async () => {
        sendMail.mockRejectedValue(new Error("SMTP down"));
        await expect(sendPasswordCompromisedEmail(user.id)).resolves.toBeUndefined();
        await expect(sendUserBlockedEmail(user.id)).resolves.toBeUndefined();
        await expect(sendMfaAppRemovedByAdminEmail({
            userId: user.id, appName: "App", adminName: "Admin", removedAt: new Date(),
        })).resolves.toBeUndefined();
        vi.stubEnv("DEVELOPER_NOTIFICATION_EMAILS", "dev1@example.com");
        await expect(sendRefreshTokenReuseConfirmedEmail({
            userId: user.id, tokenFamilyId: "family-1", trigger: "escalation", detectedAt: new Date(),
        })).resolves.toBeUndefined();
        vi.unstubAllEnvs();
    });

    it("inspection review never throws and skips an empty recipient list", async () => {
        const review = { id: "insp-1", name: "N", date: "2026-03-14", timeStart: "09:00", timeEnd: "10:00", activeCadets: 0, cadetsInspected: 0, deregisteredCadets: 0, activeDeficiencies: 0, newDeficiencies: 0, resolvedDeficiencies: 0, cadetList: [], activeDeficiencyList: [] } satisfies InspectionReview;

        await sendInspectionReviewMail([], review);
        expect(sendMail).not.toHaveBeenCalled();

        sendMail.mockRejectedValue(new Error("SMTP down"));
        await expect(sendInspectionReviewMail(["report@example.com"], review)).resolves.toBeUndefined();
    });

    it("user blocked email skips the administrator email when there are no administrators", async () => {
        await sendUserBlockedEmail(user.id);
        expect(sendMail).toHaveBeenCalledTimes(1);
    });

    it("skips emails for unknown users", async () => {
        vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
        await sendPasswordChangedEmail("unknown", "change");
        await sendPasswordCompromisedEmail("unknown");
        await sendUserBlockedEmail("unknown");
        expect(sendMail).not.toHaveBeenCalled();
    });
});
