import { InspectionReview, InspectionReviewCadet, InspectionReviewDeficiency } from "@/types/deficiencyTypes";
import dayjs from "@/lib/dayjs";
import { Worksheet } from "exceljs";
import ExcelJS from 'exceljs';

/**
 * Creates the inspection report with the sheets "Übersicht", "Kadetten" and "aktive Mängel".
 */
export const generateInspectionReviewXLSX = (inspectionReview: InspectionReview) => {

    const { activeDeficiencyList, cadetList } = inspectionReview
    // create Workbook
    const workbook = new ExcelJS.Workbook();
    workbook.created = new Date();

    // create and fill worksheets
    createOverview(workbook.addWorksheet('Übersicht'), inspectionReview);
    const cadetSheet: Worksheet = workbook.addWorksheet('Kadetten');
    const deficiencySheet = workbook.addWorksheet('aktive Mängel');
    createCadetTable(cadetSheet, cadetList);
    createDeficiencyTable(deficiencySheet, activeDeficiencyList);
    return workbook;
}


function createOverview(workSheet: Worksheet, review: InspectionReview) {
    const sections: [title: string, rows: [label: string, value: string | number][]][] = [
        ['Kontrolle', [
            ['Name', review.name],
            ['Datum', dayjs(review.date).format('DD.MM.YYYY')],
            ['Uhrzeit', `${review.timeStart} - ${review.timeEnd}`],
        ]],
        ['Personen', [
            ['Aktive Personen', review.activeCadets],
            ['Kontrolliert', review.cadetsInspected],
            ['Entschuldigt', review.deregisteredCadets],
            ['Ausgetreten (am Kontrolltag, nicht kontrolliert)', review.resignedCadets],
            ['Fehlend', review.missingCadets],
            ['Uniform vollständig (von den Kontrollierten)', review.uniformCompleteCadets],
        ]],
        ['Austritte', [
            ['Am Kontrolltag gestartet', review.resignationsStarted],
            ['Laufende Austrittsprozesse', review.resignationsActive],
            ['Davon noch Teile ausgegeben', review.resignationsWithOpenItems],
        ]],
        ['Mängel', [
            ['Neue Mängel', review.newDeficiencies],
            ['Behobene Mängel', review.resolvedDeficiencies],
            ['Aktive Mängel', review.activeDeficiencies],
        ]],
    ];

    workSheet.columns = [{ width: 50 }, { width: 25 }];
    sections.forEach(([title, rows], index) => {
        if (index > 0) workSheet.addRow([]);
        workSheet.addRow([title]).font = { bold: true };
        workSheet.addRows(rows);
    });
    workSheet.getColumn(2).alignment = { horizontal: 'left' };
}

function createCadetTable(workSheet: Worksheet, cadetList: InspectionReviewCadet[]) {
    workSheet.addTable({
        // general data and configuration
        name: 'Liste Verkehrskadetten',
        ref: 'A1',
        headerRow: true,
        totalsRow: false,
        // column definition
        columns: [
            { name: 'Nachname', filterButton: true },
            { name: 'Vorname', filterButton: true },
            { name: 'Letze Kontrolle', filterButton: true },
            { name: 'uniform Vollständig (bei der Letzten Kontrolle)', filterButton: true },
            { name: 'Anzahl Aktiver Mängel', filterButton: true },
            { name: 'Anzahl Mängel geschlossen (Diese Kontrolle)', filterButton: true },
            { name: 'Anzahl Mängel geschlossen (Insgesammt)', filterButton: true },
            { name: 'Anwesenheit', filterButton: true },
        ],
        // DATA
        rows: cadetList.map(revCad => {
            return [
                revCad.cadet.lastname,
                revCad.cadet.firstname,
                revCad.lastInspection?.date ? revCad.lastInspection.date : 'nicht kontrolliert',
                revCad.lastInspection ? (revCad.lastInspection.uniformComplete !== null) ? revCad.lastInspection.uniformComplete ? 'Vollständig' : 'Unvollständig' : '?' : '?',
                +(revCad.activeDeficiencyCount ?? 0),
                +(revCad.newlyClosedDeficiencyCount ?? 0),
                +(revCad.overalClosedDeficiencyCount ?? 0),
                revCad.attendanceStatus === 'inspected' ? 'Kontrolliert'
                    : revCad.attendanceStatus === 'excused' ? 'Entschuldigt'
                    : revCad.attendanceStatus === 'resigned' ? 'Ausgetreten'
                    : 'Fehlend',
            ]
        }),
    });
}

function createDeficiencyTable(workSheet: Worksheet, deficiencyList: InspectionReviewDeficiency[]) {
    workSheet.addTable({
        // general data and config
        name: 'Aktive Mängel',
        ref: 'A1',
        headerRow: true,
        totalsRow: false,
        // column definition
        columns: [
            { name: 'Neu' },
            { name: 'Typ' },
            { name: 'Abhängig von' },
            { name: 'Bezieht sich auf' },
            { name: 'Kadet' },
            { name: 'Beschreibung' },
            { name: 'Kommentar' },
            { name: 'erstellt am' }
        ],
        // DATA
        rows: deficiencyList.map(def => [
            def.new ? 'Neu' : 'Alt',
            def.deficiencyType.name,
            def.deficiencyType.dependent,
            def.deficiencyType.relation,
            def.cadet ? `${def.cadet.firstname} ${def.cadet.lastname}` : null,
            def.description,
            def.comment,
            def.dateCreated
        ])
    });
}
