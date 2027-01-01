import { InspectionReview, InspectionReviewCadet, InspectionReviewDeficiency, InspectionReviewDeficiencyType } from "@/types/deficiencyTypes";
import dayjs from "@/lib/dayjs";
import { Alignment, Cell, CellValue, Worksheet } from "exceljs";
import ExcelJS from 'exceljs';
import de from "@/../public/locales/de";
import { getInspectionReviewOverview } from "../inspectionReviewOverview";

const COLOR = { border: 'FFADB5BD', rowBorder: 'FFDEE2E6', header: 'FFF1F3F5', secondary: 'FF6C757D', danger: 'FFB02A37' };
// a font without a name is not shown in the default font
const FONT = { name: 'Calibri', size: 11 };
const BORDER = { style: 'thin', color: { argb: COLOR.border } } as const;
const ROW_BORDER = { style: 'thin', color: { argb: COLOR.rowBorder } } as const;
const ROW_HEIGHT = 22;
const LINE_HEIGHT = 15;
/** Row and column of the first cell with content. The empty ones before are the margin of the sheet. */
const START = 2;
/** Keeps the text away from the border of its cell. Excel only supports this horizontally. */
const PADDING = 1;

/**
 * Creates the inspection report with the sheets "Übersicht", "Kadetten" and "aktive Mängel".
 */
export const generateInspectionReviewXLSX = (inspectionReview: InspectionReview) => {
    const workbook = new ExcelJS.Workbook();
    workbook.created = new Date();

    createOverview(workbook.addWorksheet('Übersicht'), inspectionReview);
    createCadetTable(workbook.addWorksheet('Kadetten'), inspectionReview);
    createDeficiencyTable(workbook.addWorksheet('aktive Mängel'), inspectionReview);
    return workbook;
}

/** Column widths, margin, title and print settings, the same for all sheets */
function setupSheet(workSheet: Worksheet, review: InspectionReview, title: string, columnWidths: number[]) {
    workSheet.columns = [{ width: 2 }, ...columnWidths.map(width => ({ width }))];
    workSheet.getRow(1).height = 12;
    workSheet.views = [{ showGridLines: false }];
    workSheet.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

    const titleCell = workSheet.getCell(START, START);
    titleCell.value = title;
    titleCell.font = { ...FONT, bold: true, size: 16 };
    workSheet.getRow(START).height = 24;

    const subtitleCell = workSheet.getCell(START + 1, START);
    subtitleCell.value = `${dayjs(review.date).format('DD.MM.YYYY')} · ${review.timeStart} - ${review.timeEnd}`;
    subtitleCell.font = { ...FONT, color: { argb: COLOR.secondary } };
}

const styleHeaderCell = (cell: Cell) => {
    cell.font = { ...FONT, bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR.header } };
};

/** The same cards as in the side panel: two next to each other, with label, value and share, and a gap between them */
function createOverview(workSheet: Worksheet, review: InspectionReview) {
    const labels = de.inspection.closed.report.overview;
    const cards = getInspectionReviewOverview(review);
    const cardWidth = 3;

    setupSheet(workSheet, review, review.name, [48, 9, 9, 3, 48, 9, 9]);

    let top = START + 3;
    for (let i = 0; i < cards.length; i += 2) {
        const pair = cards.slice(i, i + 2);
        // cards next to each other have the same height
        const height = Math.max(...pair.map(card => card.rows.length)) + 1;

        pair.forEach((card, index) => {
            const left = START + index * (cardWidth + 1);
            for (let row = 0; row < height; row++) {
                workSheet.getRow(top + row).height = ROW_HEIGHT;
                for (let col = 0; col < cardWidth; col++) {
                    const cell = workSheet.getCell(top + row, left + col);
                    cell.border = {
                        top: row === 0 ? BORDER : undefined,
                        bottom: row === 0 || row === height - 1 ? BORDER : undefined,
                        left: col === 0 ? BORDER : undefined,
                        right: col === cardWidth - 1 ? BORDER : undefined,
                    };
                    cell.alignment = { horizontal: col === 0 ? 'left' : 'right', vertical: 'middle', indent: PADDING };
                    cell.font = FONT;
                    if (row === 0) styleHeaderCell(cell);
                }
            }

            workSheet.getCell(top, left).value = labels[card.title];
            if ('total' in card) workSheet.getCell(top, left + 1).value = card.total;

            card.rows.forEach((row, rowIndex) => {
                const [label, value, share] = [0, 1, 2].map(col => workSheet.getCell(top + 1 + rowIndex, left + col));
                label.value = labels[row.label];
                value.value = row.value;
                if ('share' in row && row.share !== undefined) {
                    share.value = row.share;
                    // the space at the end is the padding, LibreOffice ignores the indent of percentages
                    share.numFmt = '0 %" "';
                }
                if ('sub' in row) {
                    label.alignment = { ...label.alignment, indent: PADDING + 2 };
                    label.font = value.font = { ...FONT, color: { argb: COLOR.secondary } };
                }
            });
        });
        top += height + 1;
    }
}

type ListColumn<T> = {
    name: string;
    width: number;
    value: (entry: T) => CellValue;
    align?: Alignment['horizontal'];
    /** shows the value in red */
    danger?: (entry: T) => boolean;
};

/**
 * Lines a text needs in a column. Excel would only fit the row to the text without any space above and below.
 * Column widths are in digits. Most letters are narrower, which makes up for the padding and for words that do not fit in the line.
 */
const countLines = (value: CellValue, columnWidth: number) => typeof value !== 'string' ? 1 : value
    .split('\n')
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / columnWidth)), 0);

/** Values, borders and row heights of a table with a header. Returns the row after it. */
function drawTable<T>(workSheet: Worksheet, top: number, columns: ListColumn<T>[], entries: T[]) {
    const lastRow = top + entries.length;
    for (let row = top; row <= lastRow; row++) {
        const isHeader = row === top;
        const entry = entries[row - top - 1];
        columns.forEach((column, index) => {
            const cell = workSheet.getCell(row, START + index);
            cell.value = isHeader ? column.name : column.value(entry);
            cell.border = {
                top: isHeader ? BORDER : undefined,
                bottom: isHeader || row === lastRow ? BORDER : ROW_BORDER,
                left: index === 0 ? BORDER : undefined,
                right: index === columns.length - 1 ? BORDER : undefined,
            };
            // the header stays left, the filter button is on the right
            const horizontal = isHeader ? 'left' : column.align ?? 'left';
            cell.alignment = { horizontal, vertical: 'middle', wrapText: true, indent: horizontal === 'center' ? 0 : PADDING };
            cell.font = FONT;
            if (isHeader) {
                styleHeaderCell(cell);
            } else {
                if (cell.value instanceof Date) cell.numFmt = 'dd.mm.yyyy';
                if (column.danger?.(entry)) cell.font = { ...FONT, color: { argb: COLOR.danger } };
            }
        });
        const lines = isHeader ? 2 : Math.max(...columns.map(column => countLines(column.value(entry), column.width)));
        workSheet.getRow(row).height = ROW_HEIGHT + (lines - 1) * LINE_HEIGHT;
    }
    return lastRow + 1;
}

/** A table that can be filtered, its header is repeated on every printed page. Writes a text if there are no entries. */
function createList<T>(
    workSheet: Worksheet,
    top: number,
    { tableName, emptyText, columns, entries }: {
        /** Excel does not allow spaces in it */
        tableName: string,
        emptyText: string,
        columns: ListColumn<T>[],
        entries: T[],
    },
) {
    // Excel reports a file with an empty table as damaged
    if (entries.length === 0) {
        const cell = workSheet.getCell(top, START);
        cell.value = emptyText;
        cell.font = { ...FONT, color: { argb: COLOR.secondary } };
        return;
    }

    workSheet.addTable({
        name: tableName,
        ref: workSheet.getCell(top, START).address,
        headerRow: true,
        totalsRow: false,
        // no theme, the cells are styled in drawTable
        style: { theme: null as never },
        columns: columns.map(({ name }) => ({ name, filterButton: true })),
        rows: entries.map(entry => columns.map(c => c.value(entry))),
    });
    drawTable(workSheet, top, columns, entries);
    workSheet.pageSetup.printTitlesRow = `${top}:${top}`;
}

const attendanceLabels = de.inspection.closed.report.attendanceStatus;

const uniformStateLabels = de.inspection.closed.report.uniformState;

function createCadetTable(workSheet: Worksheet, review: InspectionReview) {
    const columns: ListColumn<InspectionReviewCadet>[] = [
        { name: 'Nachname', width: 22, value: c => c.cadet.lastname },
        { name: 'Vorname', width: 22, value: c => c.cadet.firstname },
        { name: 'Anwesenheit', width: 18, value: c => attendanceLabels[c.attendanceStatus], danger: c => c.attendanceStatus === 'missing' },
        {
            name: 'Letzte Kontrolle',
            width: 19,
            value: c => c.lastInspection?.date ? new Date(c.lastInspection.date) : 'nicht kontrolliert',
        },
        { name: 'Uniform', width: 19, value: c => uniformStateLabels[c.uniformState], danger: c => c.uniformState === 'incomplete' },
        { name: 'Offene Mängel', width: 15, align: 'center', value: c => +(c.activeDeficiencyCount ?? 0), danger: c => c.activeDeficiencyCount > 0 },
        { name: 'Behobene Mängel (diese Kontrolle)', width: 23, align: 'center', value: c => +(c.newlyClosedDeficiencyCount ?? 0) },
        { name: 'Behobene Mängel (insgesamt)', width: 23, align: 'center', value: c => +(c.overalClosedDeficiencyCount ?? 0) },
    ];
    const entries = review.cadetList.toSorted((a, b) =>
        a.cadet.lastname.localeCompare(b.cadet.lastname) || a.cadet.firstname.localeCompare(b.cadet.firstname));
    const top = START + 3;

    setupSheet(workSheet, review, `Kadetten (${entries.length})`, columns.map(c => c.width));
    createList(workSheet, top, { tableName: 'Kadetten', emptyText: 'Keine Personen', columns, entries });
    workSheet.views = [{ showGridLines: false, state: 'frozen', ySplit: top }];
}

/** The numbers by type on top, below them the list of the active deficiencies. Both share the column widths. */
function createDeficiencyTable(workSheet: Worksheet, review: InspectionReview) {
    const entityLabels: Record<string, string> = { cadet: 'Person', uniform: 'Uniform', material: 'Material' };
    const entityLabel = (entity?: string | null) => entity ? entityLabels[entity] ?? entity : null;

    const columns: ListColumn<InspectionReviewDeficiency>[] = [
        { name: 'Typ', width: 24, value: d => d.deficiencyType.name },
        { name: 'Abhängig von', width: 16, value: d => entityLabel(d.deficiencyType.dependent) },
        { name: 'Bezieht sich auf', width: 18, value: d => entityLabel(d.deficiencyType.relation) },
        { name: 'Neu', width: 14, value: d => d.new ? 'Neu' : 'Alt' },
        { name: 'Erstellt am', width: 15, value: d => d.dateCreated },
        { name: 'Person', width: 26, value: d => d.cadet ? `${d.cadet.firstname} ${d.cadet.lastname}` : null },
        { name: 'Beschreibung', width: 28, value: d => d.description },
        { name: 'Kommentar', width: 56, value: d => d.comment },
    ];
    setupSheet(workSheet, review, 'Mängel', columns.map(c => c.width));
    const addHeading = (row: number, text: string) => {
        const cell = workSheet.getCell(row, START);
        cell.value = text;
        cell.font = { ...FONT, bold: true, size: 13 };
        workSheet.getRow(row).height = ROW_HEIGHT;
    };
    let top = START + 3;

    if (review.deficiencyTypeCounts.length > 0) {
        addHeading(top, 'Nach Typ');
        const total = {
            name: 'Gesamt',
            dependent: null,
            active: review.activeDeficiencies,
            created: review.newDeficiencies,
            resolved: review.resolvedDeficiencies,
        };
        const typeColumns: ListColumn<Omit<InspectionReviewDeficiencyType, 'id' | 'dependent'> & { dependent: string | null }>[] = [
            { name: 'Typ', width: columns[0].width, value: t => t.name },
            { name: 'Abhängig von', width: columns[1].width, value: t => entityLabel(t.dependent) },
            { name: 'Offen', width: columns[2].width, align: 'center', value: t => t.active },
            { name: 'Neu erstellt', width: columns[3].width, align: 'center', value: t => t.created },
            { name: 'Behoben', width: columns[4].width, align: 'center', value: t => t.resolved },
        ];
        const next = drawTable(workSheet, top + 1, typeColumns, [...review.deficiencyTypeCounts, total]);
        typeColumns.forEach((_, index) => styleHeaderCell(workSheet.getCell(next - 1, START + index)));
        top = next + 1;
    }

    addHeading(top, `Offene Mängel (${review.activeDeficiencyList.length})`);
    createList(workSheet, top + 1, {
        tableName: 'OffeneMaengel',
        emptyText: 'Keine offenen Mängel',
        columns,
        entries: review.activeDeficiencyList,
    });
}
