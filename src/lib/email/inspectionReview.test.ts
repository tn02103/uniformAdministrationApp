import { InspectionReview } from "@/types/deficiencyTypes";
import { sendInspectionReviewMail } from "./inspectionReview";
import { getMailAgend } from "./mailagend";

vi.mock("./mailagend", () => ({ getMailAgend: vi.fn() }));

const review: InspectionReview = {
    id: "i1",
    name: "Quartal 1",
    date: "2026-01-15",
    timeStart: "09:00",
    timeEnd: "12:30",
    activeCadets: 10,
    cadetsInspected: 4,
    deregisteredCadets: 3,
    resignedCadets: 1,
    missingCadets: 3,
    missingTwiceCadets: 2,
    incompleteUniformCadets: 12,
    reserveItemsIssued: 13,
    resignationsStarted: 15,
    resignationsActive: 16,
    resignationsWithOpenItems: 14,
    newDeficiencies: 18,
    resolvedDeficiencies: 19,
    activeDeficiencies: 20,
    cadetsWithOpenDeficiencies: 21,
    cadetList: [],
    activeDeficiencyList: [],
};

describe("sendInspectionReviewMail", () => {
    it("contains the times and all figures of the overview", async () => {
        const sendMail = vi.fn();
        vi.mocked(getMailAgend).mockReturnValue({ sendMail } as unknown as ReturnType<typeof getMailAgend>);

        await sendInspectionReviewMail(["a@example.org"], review);

        const { html, attachments } = sendMail.mock.calls[0][0];
        const text = html.replace(/<!--.*?-->/g, "").replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
        expect(text).not.toContain("Invalid Date");
        expect(text).toContain("15.01.2026 · 09:00 - 12:30");
        expect(text).toContain("Aktive Personen|10|Kontrolliert|4 (40 %)|Abgemeldet|3|Fehlend|3|davon auch bei der letzten Kontrolle fehlend|2|");
        expect(text).toContain("Mängel|Offen|20|Neu erstellt|18|Behoben|19|Personen mit offenen Mängeln|21|");
        expect(text).toContain("Ausgegebene Uniform|Personen mit zu wenig Uniformteilen|12|Ausgegebene Reserveteile|13|");
        expect(text).toContain("Offene Austrittsprozesse|16|davon noch Teile ausgegeben|14|davon alles zurückgegeben|2|");
        expect(attachments[0].filename).toBe("Quartal 1-15.01.2026.xlsx");
    });
});
