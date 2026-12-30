import { getClosedInspectionReport } from "@/dal/inspection/closed/getReport";
import { getReportForDownload } from "@/dal/inspection/closed/getReportForDownload";
import { prisma } from "@/lib/db";
import { staticData, wrongAssosiation } from "../../../../vitest/setup-dal-integration";
import { runServerActionTest } from "../../_helper/testHelper";
import { InspectionReview } from "@/types/deficiencyTypes";

const otherOrg = wrongAssosiation;

afterEach(() => staticData.cleanup.inspection());

describe('getClosedInspectionReport', () => {
    it('returns a live InspectionReview for a valid closed inspection', async () => {
        const { success, result } = await runServerActionTest(
            getClosedInspectionReport({ inspectionId: staticData.ids.inspectionIds[0] })
        );
        expect(success).toBeTruthy();
        const report = result as InspectionReview;
        expect(report.id).toBe(staticData.ids.inspectionIds[0]);
        expect(report.name).toBeDefined();
        expect(report.date).toBeDefined();
        expect(Array.isArray(report.cadetList)).toBe(true);
        expect(Array.isArray(report.activeDeficiencyList)).toBe(true);
    });

    it('throws Unauthorized when inspectionId belongs to a different org', async () => {
        const { success, result } = await runServerActionTest(
            getClosedInspectionReport({ inspectionId: otherOrg.ids.inspectionIds[0] })
        );
        expect(success).toBeFalsy();
        expect(result).toBeDefined();
    });

    it('returns attendanceStatus as missing for a cadet inspected in a prior inspection but not the current one', async () => {
        // cadet[2] was inspected in inspection[0] (2023-06-18) but NOT inspection[1] (2023-08-13).
        // Bug: the old query used lci.id IS NOT NULL, which marked cadet[2] as 'inspected' for
        // inspection[1] because they had a cadet_inspection record from a different inspection.
        // Fix: the query now uses lci.id = inspectionId so only cadets inspected in THIS inspection
        // are marked as 'inspected'.
        const { success, result } = await runServerActionTest(
            getClosedInspectionReport({ inspectionId: staticData.ids.inspectionIds[1] })
        );
        expect(success).toBeTruthy();
        const report = result as InspectionReview;
        const cadet2Entry = report.cadetList.find(e => e.cadet.id === staticData.ids.cadetIds[2]);
        expect(cadet2Entry).toBeDefined();
        expect(cadet2Entry!.attendanceStatus).toBe('missing');
    });

    it('excludes cadets that were already RESIGNING before inspection start from cadetList', async () => {
        const returnStartedBeforeInspection = new Date('2023-08-13T07:00:00.000Z');
        await prisma.cadet.update({
            where: { id: staticData.ids.cadetIds[10] },
            data: {
                status: 'RESIGNING',
                resignedAt: returnStartedBeforeInspection,
                deletedAt: null,
            },
        });

        const { success, result } = await runServerActionTest(
            getClosedInspectionReport({ inspectionId: staticData.ids.inspectionIds[1] })
        ); 

        expect(success).toBeTruthy();
        const report = result as InspectionReview;
        const entry = report.cadetList.find((e) => e.cadet.id === staticData.ids.cadetIds[10]);
        expect(entry).toBeUndefined();
    });

    it('activeCadets counts only cadets active at inspection end', async () => {
        await prisma.cadet.update({
            where: { id: staticData.ids.cadetIds[11] },
            data: {
                status: 'RESIGNED',
                resignedAt: new Date('2023-08-13T13:00:00.000Z'),
                deletedAt: null,
            },
        });

        const { success, result } = await runServerActionTest(
            getClosedInspectionReport({ inspectionId: staticData.ids.inspectionIds[1] })
        );

        expect(success).toBeTruthy();
        const report = result as InspectionReview;
        expect(report.activeCadets).toBe(10);
    });

    describe('activeDeficiencyList', () => {
        const { deficiencyIds, inspectionIds } = staticData.ids;
        const getIds = (report: InspectionReview) => report.activeDeficiencyList.map(d => d.id).sort();
        const pick = (...indexes: number[]) => indexes.map(i => deficiencyIds[i]).sort();

        const getReport = async (inspectionId: string) => {
            const { success, result } = await runServerActionTest(getClosedInspectionReport({ inspectionId }));
            expect(success).toBeTruthy();
            return result as InspectionReview;
        };

        it('does not return deficiencies or member names of other organisations', async () => {
            // Bug: the query had no WHERE clause and returned the deficiencies of all organisations.
            const foreignCount = await prisma.deficiency.count({
                where: { id: { in: otherOrg.ids.deficiencyIds }, dateResolved: null },
            });
            expect(foreignCount).toBeGreaterThan(0);

            const report = await getReport(inspectionIds[1]);

            expect(report.activeDeficiencyList.length).toBeGreaterThan(0);
            expect(getIds(report).filter(id => !deficiencyIds.includes(id))).toEqual([]);
            const cadetIds = report.activeDeficiencyList.flatMap(d => d.cadet ? [d.cadet.id] : []);
            expect(cadetIds.filter(id => !staticData.ids.cadetIds.includes(id))).toEqual([]);
        });

        it('does not return deficiencies of other organisations in the report for the XLSX download', async () => {
            const report = await getReportForDownload(inspectionIds[1], staticData.fk_assosiation);

            expect(getIds(report!)).toEqual(pick(1, 3, 5, 7, 8, 9, 10, 11, 12, 13, 15));
        });

        it('does not return deficiencies resolved on or before the inspection date', async () => {
            // deficiencies 0, 2, 4, 6 and 14 were resolved on the date of inspection[1]
            const report = await getReport(inspectionIds[1]);

            expect(getIds(report)).toEqual(pick(1, 3, 5, 7, 8, 9, 10, 11, 12, 13, 15));
        });

        it('returns deficiencies resolved after the inspection, but none created after it', async () => {
            // deficiencies 0, 2, 4 and 6 were still active at inspection[0] and resolved at inspection[1];
            // deficiencies 3, 7, 8 and 11 to 15 were created after inspection[0]
            const report = await getReport(inspectionIds[0]);

            expect(getIds(report)).toEqual(pick(0, 1, 2, 4, 5, 6, 9, 10));
        });

        it('applies the cut-off per day: created on the inspection day counts as active, resolved on it does not', async () => {
            await prisma.deficiency.update({
                where: { id: deficiencyIds[3] },
                data: { dateCreated: new Date('2023-08-13T10:30:00.000Z') },
            });
            await prisma.deficiency.update({
                where: { id: deficiencyIds[5] },
                data: { dateResolved: new Date('2023-08-13T10:30:00.000Z') },
            });

            const report = await getReport(inspectionIds[1]);

            expect(getIds(report)).toEqual(pick(1, 3, 7, 8, 9, 10, 11, 12, 13, 15));
            expect(report.activeDeficiencyList).toHaveLength(report.activeDeficiencies);
        });

        it.each([0, 1])('has as many entries as the activeDeficiencies count for inspection %i', async (index) => {
            const report = await getReport(inspectionIds[index]);

            expect(report.activeDeficiencies).toBeGreaterThan(0);
            expect(report.activeDeficiencyList).toHaveLength(report.activeDeficiencies);
        });
    });
});
