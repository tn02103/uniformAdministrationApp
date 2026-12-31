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

        // the numbers add up without the resigned members, and are the same in the report and in the list of closed inspections
        const { activeCadets, cadetsInspected, deregisteredCadets, resignedCadets, missingCadets } = report;
        expect(cadetsInspected + deregisteredCadets + missingCadets).toBe(activeCadets);
        expect(report.cadetList).toHaveLength(activeCadets + resignedCadets);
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

describe('uniform figures of the report', () => {
    const org = ids.fk_assosiation;
    const [genType, plainType] = [ids.uniformTypeIds[0], ids.uniformTypeIds[2]]; // with and without generations
    const [genItem, plainItem] = [ids.uniformIds[0][0], ids.uniformIds[2][0]];
    const issue = (fk_uniform: string, dateIssued = '2023-01-01', dateReturned?: string, fk_cadet = cadetId) => prisma.uniformIssued.create({
        data: { fk_cadet, fk_uniform, dateIssued: new Date(dateIssued), dateReturned: dateReturned ? new Date(dateReturned) : null },
    });
    const setDefault = (id: string, issuedDefault: number) => prisma.uniformType.update({ where: { id }, data: { issuedDefault } });

    // start without issued items, required items and reserves
    beforeEach(async () => {
        await prisma.uniformIssued.deleteMany({ where: { cadet: { fk_assosiation: org } } });
        await prisma.uniformType.updateMany({ where: { fk_assosiation: org }, data: { issuedDefault: 0 } });
        await prisma.uniform.updateMany({ where: { type: { fk_assosiation: org } }, data: { isReserve: false } });
        await prisma.uniformGeneration.updateMany({ where: { type: { fk_assosiation: org } }, data: { isReserve: false } });
    });
    afterEach(() => staticData.resetData());

    it('counts active members with not enough items, also if they were not inspected', async () => {
        expect((await getReport()).incompleteUniformCadets).toBe(0);

        await setDefault(genType, 2);
        const report = await getReport();
        expect(report.incompleteUniformCadets).toBe(report.activeCadets);

        await issue(genItem);
        expect((await getReport()).incompleteUniformCadets).toBe(report.activeCadets);
        await issue(ids.uniformIds[0][1]);
        expect((await getReport()).incompleteUniformCadets).toBe(report.activeCadets - 1);

        // a second type is missing now
        await setDefault(plainType, 1);
        expect((await getReport()).incompleteUniformCadets).toBe(report.activeCadets);
    });

    it('does not count types that were deleted before the inspection', async () => {
        await setDefault(genType, 1);
        await prisma.uniformType.update({ where: { id: genType }, data: { recdelete: new Date('2023-08-12T10:00:00.000Z') } });
        expect((await getReport()).incompleteUniformCadets).toBe(0);
    });

    it.each([
        { name: 'returned before', issued: '2023-01-01', returned: '2023-08-12', counted: false },
        { name: 'returned on the day', issued: '2023-01-01', returned: '2023-08-13', counted: false },
        { name: 'returned after', issued: '2023-01-01', returned: '2023-08-14', counted: true },
        { name: 'issued on the day', issued: '2023-08-13', returned: undefined, counted: true },
        { name: 'issued after', issued: '2023-08-14', returned: undefined, counted: false },
    ])('uses the items issued at the end of the inspection day: $name', async ({ issued, returned, counted }) => {
        await setDefault(plainType, 1);
        await prisma.uniform.update({ where: { id: plainItem }, data: { isReserve: true } });
        await issue(plainItem, issued, returned);

        const report = await getReport();
        expect(report.incompleteUniformCadets).toBe(report.activeCadets - (counted ? 1 : 0));
        expect(report.reserveItemsIssued).toBe(counted ? 1 : 0);
    });

    it('counts reserve items by item and by generation, the latter only if the type uses generations', async () => {
        await issue(genItem);
        await issue(plainItem);
        expect((await getReport()).reserveItemsIssued).toBe(0);

        await prisma.uniform.update({ where: { id: plainItem }, data: { isReserve: true } });
        expect((await getReport()).reserveItemsIssued).toBe(1);

        const { fk_generation } = await prisma.uniform.findUniqueOrThrow({ where: { id: genItem } });
        await prisma.uniformGeneration.update({ where: { id: fk_generation! }, data: { isReserve: true } });
        expect((await getReport()).reserveItemsIssued).toBe(2);

        await prisma.uniformType.update({ where: { id: genType }, data: { usingGenerations: false } });
        expect((await getReport()).reserveItemsIssued).toBe(1);
    });

    it('does not count members who resigned on the inspection day', async () => {
        await setDefault(genType, 1);
        await prisma.uniform.update({ where: { id: plainItem }, data: { isReserve: true } });
        await issue(plainItem);
        const before = await getReport();
        expect(before.reserveItemsIssued).toBe(1);

        await setResignedAt('2023-08-13T10:00:00.000Z');
        const after = await getReport();
        expect(after.activeCadets).toBe(before.activeCadets - 1);
        expect(after.incompleteUniformCadets).toBe(before.incompleteUniformCadets - 1);
        expect(after.reserveItemsIssued).toBe(0);
    });

    it('ignores items and members of another organisation', async () => {
        const [foreignItem, foreignCadet] = [wrongAssosiation.ids.uniformIds[2][0], wrongAssosiation.ids.cadetIds[0]];
        const { isReserve } = await prisma.uniform.findUniqueOrThrow({ where: { id: foreignItem } });
        const before = await getReport();
        await prisma.uniform.update({ where: { id: foreignItem }, data: { isReserve: true } });
        const entry = await issue(foreignItem, '2023-01-02', undefined, foreignCadet);
        try {
            const after = await getReport();
            expect(after.reserveItemsIssued).toBe(before.reserveItemsIssued);
            expect(after.incompleteUniformCadets).toBe(before.incompleteUniformCadets);
        } finally {
            await prisma.uniformIssued.delete({ where: { id: entry.id } });
            await prisma.uniform.update({ where: { id: foreignItem }, data: { isReserve } });
        }
    });
});

describe('members missing twice in a row', () => {
    const previousId = ids.inspectionIds[0]; // 2023-06-18

    it('counts members missing in this and in the previous closed inspection', async () => {
        await prisma.cadetInspection.deleteMany({ where: { fk_cadet: cadetId, fk_inspection: previousId } });
        const { missingTwiceCadets, missingCadets } = await getReport();
        expect(missingTwiceCadets).toBeGreaterThan(0);
        expect(missingTwiceCadets).toBeLessThanOrEqual(missingCadets);

        // deregistered last time
        await prisma.deregistration.create({ data: { fk_cadet: cadetId, fk_inspection: previousId } });
        expect((await getReport()).missingTwiceCadets).toBe(missingTwiceCadets - 1);
        await prisma.deregistration.deleteMany({ where: { fk_cadet: cadetId, fk_inspection: previousId } });

        // inspected this time
        await setInspected();
        expect((await getReport()).missingTwiceCadets).toBe(missingTwiceCadets - 1);
    });

    it('is 0 without an earlier closed inspection', async () => {
        const { result } = await runServerActionTest(getClosedInspectionReport({ inspectionId: previousId }));
        expect((result as InspectionReview).missingCadets).toBeGreaterThan(0);
        expect((result as InspectionReview).missingTwiceCadets).toBe(0);
    });
});

describe('members with open deficiencies', () => {
    const dates = (created: string, resolved?: string) => ({
        dateCreated: new Date(created), dateResolved: resolved ? new Date(resolved) : null,
    });
    beforeEach(async () => {
        await prisma.deficiency.deleteMany({ where: { type: { fk_assosiation: ids.fk_assosiation } } });
    });
    afterEach(() => staticData.resetData());

    const add = (created: string, resolved?: string) => prisma.deficiency.create({
        data: {
            fk_deficiencyType: ids.deficiencyTypeIds[0], fk_cadet: cadetId, description: 'test', comment: '',
            userCreated: 'mana', userUpdated: 'mana', ...dates(created, resolved),
        },
    });

    it.each([
        { name: 'never resolved', created: '2023-08-01', resolved: undefined, open: 1 },
        { name: 'created on the inspection day', created: '2023-08-13', resolved: undefined, open: 1 },
        { name: 'created after it', created: '2023-08-14', resolved: undefined, open: 0 },
        { name: 'resolved before it', created: '2023-08-01', resolved: '2023-08-12', open: 0 },
        { name: 'resolved on the inspection day', created: '2023-08-01', resolved: '2023-08-13', open: 0 },
        { name: 'resolved after it', created: '2023-08-01', resolved: '2023-08-14', open: 1 },
    ])('$name', async ({ created, resolved, open }) => {
        await add(created, resolved);
        const report = await getReport();
        expect(report.cadetsWithOpenDeficiencies).toBe(open);
        expect(report.activeDeficiencies).toBe(open);
    });

    it('counts a member with several deficiencies once, and no resigned members', async () => {
        await add('2023-08-01');
        await add('2023-08-02');
        expect(await getReport()).toMatchObject({ cadetsWithOpenDeficiencies: 1, activeDeficiencies: 2 });

        await setResignedAt('2023-08-13T10:00:00.000Z');
        expect(await getReport()).toMatchObject({ cadetsWithOpenDeficiencies: 0, activeDeficiencies: 2 });
    });
});
