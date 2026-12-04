import { getClosedInspectionList } from "@/dal/inspection/closed/get";
import { getClosedInspectionReport } from "@/dal/inspection/closed/getReport";
import { prisma } from "@/lib/db";
import { InspectionReview } from "@/types/deficiencyTypes";
import { StaticData } from "../../../../tests/_playwrightConfig/testData/staticDataLoader";
import { runServerActionTest } from "../../_helper/testHelper";

const staticData = new StaticData(0);
const otherOrg = new StaticData(1);

afterEach(() => staticData.cleanup.inspection());

describe('getClosedInspectionList', () => {
    it('returns only closed inspections (timeEnd not null), ordered by date DESC', async () => {
        const { success, result } = await runServerActionTest(getClosedInspectionList());
        expect(success).toBeTruthy();
        expect(result).toBeInstanceOf(Array);

        const ids = (result as { id: string }[]).map(r => r.id);
        expect(ids).toContain(staticData.ids.inspectionIds[0]);
        expect(ids).toContain(staticData.ids.inspectionIds[1]);
        // inspections without timeEnd must not be returned
        expect(ids).not.toContain(staticData.ids.inspectionIds[2]);
        expect(ids).not.toContain(staticData.ids.inspectionIds[3]);
        expect(ids).not.toContain(staticData.ids.inspectionIds[4]);

        // ordered by date DESC: inspectionIds[1] (2023-08-13) before inspectionIds[0] (2023-06-18)
        expect(ids.indexOf(staticData.ids.inspectionIds[1])).toBeLessThan(
            ids.indexOf(staticData.ids.inspectionIds[0])
        );
    });

    it('returns numeric stats for each closed inspection', async () => {
        const { success, result } = await runServerActionTest(getClosedInspectionList());
        expect(success).toBeTruthy();
        const list = result as {
            id: string;
            activeCadets: number;
            cadetsInspected: number;
            deregisteredCadets: number;
            missingCadets: number;
            uniformCompletePercent: number;
        }[];
        const insp = list.find(r => r.id === staticData.ids.inspectionIds[0]);
        expect(insp).toBeDefined();
        expect(typeof insp!.activeCadets).toBe('number');
        expect(typeof insp!.cadetsInspected).toBe('number');
        expect(typeof insp!.deregisteredCadets).toBe('number');
        expect(typeof insp!.missingCadets).toBe('number');
        // missingCadets = activeCadets - cadetsInspected - deregisteredCadets
        expect(insp!.missingCadets).toBe(
            insp!.activeCadets - insp!.cadetsInspected - insp!.deregisteredCadets
        );
    });

    it('does not return inspections from a different organisation', async () => {
        global.__ASSOSIATION__ = otherOrg.fk_assosiation;
        const { success, result } = await runServerActionTest(getClosedInspectionList());
        global.__ASSOSIATION__ = staticData.fk_assosiation;

        expect(success).toBeTruthy();
        const ids = (result as { id: string }[]).map(r => r.id);
        expect(ids).not.toContain(staticData.ids.inspectionIds[0]);
        expect(ids).not.toContain(staticData.ids.inspectionIds[1]);
    });

    it('includes cadets soft-deleted AFTER the inspection date in activeCadets count', async () => {
        // cadet[8] has recdelete = 2023-08-16, which is after inspection[0] date 2023-06-18.
        // Bug: the old query used recdelete IS NULL, which excluded cadet[8] giving activeCadets = 9.
        // Fix: the query now also counts cadets whose recdelete date is after the inspection date.
        const { success, result } = await runServerActionTest(getClosedInspectionList());
        expect(success).toBeTruthy();
        const list = result as { id: string; activeCadets: number }[];
        const insp = list.find(r => r.id === staticData.ids.inspectionIds[0]);
        expect(insp).toBeDefined();
        // All 12 cadets are active on 2023-06-18, including cadet[8] deleted on 2023-08-16.
        expect(insp!.activeCadets).toBe(12);
    });

    describe('members that resigned or were created around the inspection', () => {
        afterEach(() => staticData.cleanup.cadet());

        it('excludes members that resigned before the inspection ended from activeCadets', async () => {
            // inspection[1] took place on 2023-08-13. cadet[10] is RESIGNING since 2023-08-11 (resignedAt set, deletedAt null).
            // Bug: the list query only checked deleted_at, so resigned members were still counted as active.
            const { success, result } = await runServerActionTest(getClosedInspectionList());
            expect(success).toBeTruthy();
            const insp = (result as { id: string; activeCadets: number }[])
                .find(r => r.id === staticData.ids.inspectionIds[1]);

            // 12 cadets - cadet[8] (deleted 2023-08-16 is after the inspection, still counted) - cadet[10] (resigned 2023-08-11)
            expect(insp!.activeCadets).toBe(11);
        });

        it('excludes members that were created after the inspection date from activeCadets', async () => {
            await prisma.cadet.update({
                where: { id: staticData.ids.cadetIds[0] },
                data: { createdAt: new Date('2023-08-14T10:00:00.000Z') },
            });

            const { success, result } = await runServerActionTest(getClosedInspectionList());
            expect(success).toBeTruthy();
            const insp = (result as { id: string; activeCadets: number }[])
                .find(r => r.id === staticData.ids.inspectionIds[1]);

            expect(insp!.activeCadets).toBe(10);
        });

        it('counts the same activeCadets as the inspection report', async () => {
            const { result: list } = await runServerActionTest(getClosedInspectionList());
            const { result: report } = await runServerActionTest(
                getClosedInspectionReport({ inspectionId: staticData.ids.inspectionIds[1] })
            );

            const insp = (list as { id: string; activeCadets: number }[])
                .find(r => r.id === staticData.ids.inspectionIds[1]);
            expect(insp!.activeCadets).toBe((report as InspectionReview).activeCadets);
        });
    });
});
