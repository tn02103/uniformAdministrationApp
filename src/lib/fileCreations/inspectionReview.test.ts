import { InspectionReview } from "@/types/deficiencyTypes";
import { Worksheet } from "exceljs";
import { generateInspectionReviewXLSX } from "./inspectionReview";

const review: InspectionReview = {
    id: "i1",
    name: "Quartal 1",
    date: "2026-01-15",
    timeStart: "09:00",
    timeEnd: "12:00",
    activeCadets: 9,
    cadetsInspected: 4,
    deregisteredCadets: 3,
    resignedCadets: 1,
    missingCadets: 2,
    missingTwiceCadets: 11,
    missingThreeTimesCadets: 31,
    missingFourTimesCadets: 32,
    resignationsOpenBefore: 33,
    resignationsFinished: 34,
    activeUniformDeficiencies: 35,
    activeCadetDeficiencies: 36,
    deficiencyTypeCounts: [],
    incompleteUniformCadets: 12,
    reserveItemsIssued: 13,
    cadetsWithOpenDeficiencies: 21,
    resignationsStarted: 15,
    resignationsActive: 16,
    resignationsWithOpenItems: 14,
    newDeficiencies: 18,
    resolvedDeficiencies: 19,
    activeDeficiencies: 20,
    cadetList: [{
        cadet: { id: "c1", firstname: "Lea", lastname: "Gross" },
        attendanceStatus: "resigned",
        uniformState: "returned",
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

        const sheet = workbook.worksheets[0];
        /** label, value and share of all rows of the card that starts in the given cell */
        const card = (row: number, column: number, rows: number) => Array.from({ length: rows }, (_, i) =>
            [0, 1, 2].map(c => sheet.getCell(row + i, column + c).value).filter(v => v !== null));

        expect(sheet.getCell('B2').value).toBe('Quartal 1');
        expect(sheet.getCell('B3').value).toBe('15.01.2026 · 09:00 - 12:00');
        expect(card(5, 2, 7)).toEqual([
            ['Aktive Personen', 9],
            ['Kontrolliert', 4, 4 / 9],
            ['Abgemeldet', 3],
            ['Fehlend', 2],
            ['davon mind. 2-mal in Folge', 11],
            ['davon mind. 3-mal in Folge', 31],
            ['davon mind. 4-mal in Folge', 32],
        ]);
        expect(card(5, 6, 7)).toEqual([
            ['Mängel'],
            ['Offen', 20],
            ['davon Personenmängel', 36],
            ['davon Uniformmängel', 35],
            ['Neu erstellt', 18],
            ['Behoben', 19],
            ['Personen mit offenen Mängeln', 21],
        ]);
        expect(card(13, 2, 3)).toEqual([
            ['Ausgegebene Uniform'],
            ['Personen mit zu wenig Uniformteilen', 12],
            ['Ausgegebene Reserveteile', 13],
        ]);
        expect(card(13, 6, 7)).toEqual([
            ['Austritte'],
            ['Offen vor dem Kontrolltag', 33],
            ['Am Kontrolltag gestartet', 15],
            ['Am Kontrolltag abgeschlossen', 34],
            ['Offen nach dem Kontrolltag', 16],
            ['davon noch Teile ausgegeben', 14],
            ['davon alles zurückgegeben', 2],
        ]);
    });

    const rowValues = (sheet: Worksheet, row: number) => (sheet.getRow(row).values as unknown[]).slice(2);

    it("lists the members sorted by name, resigned ones too", () => {
        const { cadetList } = review;
        const sheet = generateInspectionReviewXLSX({
            ...review,
            cadetList: [...cadetList, {
                ...cadetList[0],
                cadet: { id: "c2", firstname: "Max", lastname: "Adler" },
                attendanceStatus: "inspected",
                uniformState: "incomplete",
                lastInspection: { id: "i1", date: "2026-01-15" },
                activeDeficiencyCount: 2,
            }],
        }).getWorksheet("Kadetten")!;

        expect(sheet.getCell("B2").value).toBe("Kadetten (2)");
        expect(rowValues(sheet, 5).slice(0, 4)).toEqual(["Nachname", "Vorname", "Anwesenheit", "Letzte Kontrolle"]);
        expect(rowValues(sheet, 6)).toEqual(["Adler", "Max", "Kontrolliert", new Date("2026-01-15"), "Unvollständig", 2, 0, 0]);
        expect(rowValues(sheet, 7)).toEqual(["Gross", "Lea", "Ausgetreten", "nicht kontrolliert", "Zurückgegeben", 0, 0, 0]);
    });

    it("shows the deficiencies by type above the list", () => {
        const sheet = generateInspectionReviewXLSX({
            ...review,
            deficiencyTypeCounts: [
                { id: "t1", name: "Kleidung", dependent: "cadet", active: 15, created: 8, resolved: 19 },
                { id: "t2", name: "Beschädigt", dependent: "uniform", active: 5, created: 10, resolved: 0 },
            ],
            activeDeficiencyList: [{
                id: "d1",
                new: true,
                description: "Hemd fehlt",
                comment: "Bestellt",
                dateCreated: new Date("2026-01-15"),
                cadet: { id: "c1", firstname: "Lea", lastname: "Gross" },
                deficiencyType: { id: "t1", name: "Kleidung", dependent: "cadet", relation: "uniform" },
            }],
        }).getWorksheet("aktive Mängel")!;

        expect(rowValues(sheet, 5)).toEqual(["Nach Typ"]);
        expect(rowValues(sheet, 6)).toEqual(["Typ", "Abhängig von", "Offen", "Neu erstellt", "Behoben"]);
        expect(rowValues(sheet, 7)).toEqual(["Kleidung", "Person", 15, 8, 19]);
        expect(rowValues(sheet, 8)).toEqual(["Beschädigt", "Uniform", 5, 10, 0]);
        expect(rowValues(sheet, 9)).toEqual(["Gesamt", undefined, 20, 18, 19]);
        expect(rowValues(sheet, 11)).toEqual(["Offene Mängel (1)"]);
        expect(rowValues(sheet, 13)).toEqual(["Kleidung", "Person", "Uniform", "Neu", new Date("2026-01-15"), "Lea Gross", "Hemd fehlt", "Bestellt"]);
    });

    it("writes a text instead of an empty table, and valid table names", async () => {
        const workbook = generateInspectionReviewXLSX(review);
        const deficiencies = workbook.getWorksheet("aktive Mängel")!;
        expect(deficiencies.getCell("B6").value).toBe("Keine offenen Mängel");
        expect(deficiencies.getTables()).toHaveLength(0);

        const names = workbook.getWorksheet("Kadetten")!.getTables().map(t => (t as unknown as { name: string }).name);
        expect(names).toEqual(["Kadetten"]);
        await expect(workbook.xlsx.writeBuffer()).resolves.toBeDefined();
    });
});
