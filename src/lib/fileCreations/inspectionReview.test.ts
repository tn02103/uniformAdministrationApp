import { InspectionReview } from "@/types/deficiencyTypes";
import { generateInspectionReviewXLSX } from "./inspectionReview";

const review: InspectionReview = {
    id: "i1",
    name: "Quartal 1",
    date: "2026-01-15",
    timeStart: "09:00",
    timeEnd: "12:00",
    activeCadets: 10,
    cadetsInspected: 4,
    deregisteredCadets: 3,
    resignedCadets: 1,
    missingCadets: 2,
    uniformCompleteCadets: 14,
    resignationsStarted: 15,
    resignationsActive: 16,
    resignationsWithOpenItems: 17,
    newDeficiencies: 18,
    resolvedDeficiencies: 19,
    activeDeficiencies: 20,
    cadetList: [{
        cadet: { id: "c1", firstname: "Lea", lastname: "Gross" },
        attendanceStatus: "resigned",
        activeDeficiencyCount: 0,
        newlyClosedDeficiencyCount: 0,
        overalClosedDeficiencyCount: 0,
    }],
    activeDeficiencyList: [],
};

describe("generateInspectionReviewXLSX", () => {
    it("starts with an overview of the general numbers", () => {
        const workbook = generateInspectionReviewXLSX(review);
        expect(workbook.worksheets.map(s => s.name)).toEqual(["Übersicht", "Kadetten", "aktive Mängel"]);

        const values: Record<string, unknown> = {};
        workbook.worksheets[0].eachRow(row => { values[String(row.getCell(1).value)] = row.getCell(2).value; });
        expect(values).toMatchObject({
            'Datum': '15.01.2026',
            'Uhrzeit': '09:00 - 12:00',
            'Aktive Personen': 10,
            'Kontrolliert': 4,
            'Entschuldigt': 3,
            'Ausgetreten (am Kontrolltag, nicht kontrolliert)': 1,
            'Fehlend': 2,
            'Uniform vollständig (von den Kontrollierten)': 14,
            'Am Kontrolltag gestartet': 15,
            'Laufende Austrittsprozesse': 16,
            'Davon noch Teile ausgegeben': 17,
            'Neue Mängel': 18,
            'Behobene Mängel': 19,
            'Aktive Mängel': 20,
        });
    });

    it("shows resigned members in the member list", () => {
        const sheet = generateInspectionReviewXLSX(review).getWorksheet("Kadetten")!;
        expect(sheet.getRow(2).getCell(8).value).toBe("Ausgetreten");
    });
});
