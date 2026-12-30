import { prisma } from "@/lib/db";
import { ClosedInspectionSummary, InspectionReview } from "@/types/deficiencyTypes";
import { CadetInspectionHistoryRow } from "@/types/inspectionTypes";
import { staticData, wrongAssosiation } from "../../../vitest/setup-dal-integration";
import { runServerActionTest } from "../_helper/testHelper";
import { getInspectionsByCadet } from "./cadet/getHistory";
import { getClosedInspectionList } from "./closed/get";
import { getClosedInspectionReport } from "./closed/getReport";

const { ids } = staticData;
/** closed inspection on 2023-08-13 */
const inspectionId = ids.inspectionIds[1];
/** ACTIVE member, neither inspected nor excused in the inspection */
const cadetId = ids.cadetIds[0];

const setResignedAt = (date: string) => prisma.cadet.update({
    where: { id: cadetId },
    data: { status: 'RESIGNING', resignedAt: new Date(date) },
});
const setInspected = () => prisma.cadetInspection.create({
    data: { fk_cadet: cadetId, fk_inspection: inspectionId, uniformComplete: true, inspector: 'mana' },
});
const setExcused = () => prisma.deregistration.create({
    data: { fk_cadet: cadetId, fk_inspection: inspectionId },
});

const getReport = async () => {
    const { success, result } = await runServerActionTest(getClosedInspectionReport({ inspectionId }));
    expect(success).toBeTruthy();
    return result as InspectionReview;
};
const getSummary = async () => {
    const { success, result } = await runServerActionTest(getClosedInspectionList());
    expect(success).toBeTruthy();
    return (result as ClosedInspectionSummary[]).find(i => i.id === inspectionId)!;
};
const getHistoryState = async () => {
    const { success, result } = await runServerActionTest(getInspectionsByCadet({ cadetId }));
    expect(success).toBeTruthy();
    return (result as CadetInspectionHistoryRow[]).find(i => i.id === inspectionId)?.attendanceState;
};

afterEach(async () => {
    await staticData.cleanup.inspection();
    await staticData.cleanup.cadet();
});

describe('inspection attendance rule', () => {
    const before = '2023-08-12T10:00:00.000Z';
    const sameDay = '2023-08-13T10:00:00.000Z';
    const after = '2023-08-14T10:00:00.000Z';

    it.each([
        { name: 'before the day, inspected', resignedAt: before, setup: setInspected, expected: 'inspected' },
        { name: 'before the day, excused', resignedAt: before, setup: setExcused, expected: undefined },
        { name: 'before the day, neither', resignedAt: before, setup: undefined, expected: undefined },
        { name: 'on the day, inspected', resignedAt: sameDay, setup: setInspected, expected: 'inspected' },
        { name: 'on the day, excused', resignedAt: sameDay, setup: setExcused, expected: 'excused' },
        { name: 'on the day, neither', resignedAt: sameDay, setup: undefined, expected: 'resigned' },
        { name: 'after the day, inspected', resignedAt: after, setup: setInspected, expected: 'inspected' },
        { name: 'after the day, excused', resignedAt: after, setup: setExcused, expected: 'excused' },
        { name: 'after the day, neither', resignedAt: after, setup: undefined, expected: 'missing' },
        // timestamps are stored in UTC, the inspection date is the German day (UTC+2 in summer)
        { name: '00:30 local time on the day', resignedAt: '2023-08-12T22:30:00.000Z', setup: undefined, expected: 'resigned' },
        { name: '00:30 local time on the next day', resignedAt: '2023-08-13T22:30:00.000Z', setup: undefined, expected: 'missing' },
    ])('resigned $name: $expected in report, list and history', async ({ resignedAt, setup, expected }) => {
        await setResignedAt(resignedAt);
        await setup?.();

        const report = await getReport();
        expect(report.cadetList.find(c => c.cadet.id === cadetId)?.attendanceStatus).toBe(expected);
        expect(await getHistoryState()).toBe(expected);

        // the numbers add up, and are the same in the report and in the list of closed inspections
        const { activeCadets, cadetsInspected, deregisteredCadets, resignedCadets, missingCadets } = report;
        expect(cadetsInspected + deregisteredCadets + resignedCadets + missingCadets).toBe(activeCadets);
        expect(report.cadetList).toHaveLength(activeCadets);
        expect(await getSummary()).toMatchObject({ activeCadets, cadetsInspected, deregisteredCadets, resignedCadets, missingCadets });
    });

    it('does not contain members of another organisation', async () => {
        const report = await getReport();
        const otherIds = wrongAssosiation.ids.cadetIds;
        expect(report.cadetList.some(c => otherIds.includes(c.cadet.id))).toBe(false);
    });
});

describe('resignation figures of the report', () => {
    const processId = ids.resignationProcessIds[0]; // process of cadet[10]
    const memberId = ids.cadetIds[10];

    beforeEach(async () => {
        await prisma.uniformIssued.deleteMany({ where: { fk_cadet: memberId } });
        await prisma.materialIssued.deleteMany({ where: { fk_cadet: memberId } });
        await prisma.resignationProcess.updateMany({
            where: { fk_assosiation: ids.fk_assosiation },
            data: { createdAt: new Date('2023-09-01T10:00:00.000Z') },
        });
        await prisma.resignationProcess.update({
            where: { id: processId },
            data: { createdAt: new Date('2023-08-11T10:00:00.000Z'), finishedAt: null },
        });
    });
    afterEach(() => staticData.resetData());

    it('counts resignations started on the inspection day', async () => {
        expect((await getReport()).resignationsStarted).toBe(0);
        await setResignedAt('2023-08-13T10:00:00.000Z');
        expect((await getReport()).resignationsStarted).toBe(1);
    });

    it('counts processes that were running at the inspection, also if they are finished by now', async () => {
        expect((await getReport()).resignationsActive).toBe(1);

        await prisma.resignationProcess.update({ where: { id: processId }, data: { finishedAt: new Date('2023-08-20T10:00:00.000Z') } });
        expect((await getReport()).resignationsActive).toBe(1);

        await prisma.resignationProcess.update({ where: { id: processId }, data: { finishedAt: new Date('2023-08-12T10:00:00.000Z') } });
        expect((await getReport()).resignationsActive).toBe(0);
    });

    it('counts running processes with items that were issued at the inspection', async () => {
        expect((await getReport()).resignationsWithOpenItems).toBe(0);

        const issued = await prisma.materialIssued.create({
            data: { fk_cadet: memberId, fk_material: ids.materialIds[0], quantity: 1, dateIssued: new Date('2023-01-01T10:00:00.000Z') },
        });
        expect((await getReport()).resignationsWithOpenItems).toBe(1);

        await prisma.materialIssued.update({ where: { id: issued.id }, data: { dateReturned: new Date('2023-08-20T10:00:00.000Z') } });
        expect((await getReport()).resignationsWithOpenItems).toBe(1);

        await prisma.materialIssued.update({ where: { id: issued.id }, data: { dateReturned: new Date('2023-08-12T10:00:00.000Z') } });
        expect((await getReport()).resignationsWithOpenItems).toBe(0);
    });
});
