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
const createProcess = (createdAt: string, finishedAt?: string) => prisma.resignationProcess.create({
    data: {
        cadetId,
        templateId: ids.resignationProcessTemplateIds[0],
        fk_assosiation: ids.fk_assosiation,
        createdAt: new Date(createdAt),
        finishedAt: finishedAt ? new Date(finishedAt) : null,
    },
});
const setInspected = () => prisma.cadetInspection.upsert({
    where: { fk_inspection_fk_cadet: { fk_cadet: cadetId, fk_inspection: inspectionId } },
    create: { fk_cadet: cadetId, fk_inspection: inspectionId, uniformComplete: true, inspector: 'mana' },
    update: { uniformComplete: true, inspector: 'mana' },
});
const setExcused = () => prisma.deregistration.create({
    data: { fk_cadet: cadetId, fk_inspection: inspectionId },
});

// The results are saved when an inspection is closed, so they are saved anew before reading them:
// these tests are about the rules, _result.integration.test.ts checks that saved results do not change
const getReport = async () => {
    await staticData.fill.inspectionResults();
    const { success, result } = await runServerActionTest(getClosedInspectionReport({ inspectionId }));
    expect(success).toBeTruthy();
    return result as InspectionReview;
};
const getSummary = async () => {
    await staticData.fill.inspectionResults();
    const { success, result } = await runServerActionTest(getClosedInspectionList());
    expect(success).toBeTruthy();
    return (result as ClosedInspectionSummary[]).find(i => i.id === inspectionId)!;
};
const getHistoryState = async () => {
    await staticData.fill.inspectionResults();
    const { success, result } = await runServerActionTest(getInspectionsByCadet({ cadetId }));
    expect(success).toBeTruthy();
    return (result as CadetInspectionHistoryRow[]).find(i => i.id === inspectionId)?.attendanceState;
};

afterEach(() => staticData.resetData());

describe('inspection attendance rule', () => {
    const before = '2023-08-12T10:00:00.000Z';
    const sameDay = '2023-08-13T10:00:00.000Z';
    const after = '2023-08-14T10:00:00.000Z';

    it.each([
        { name: 'before the day, inspected', resignedAt: before, setup: setInspected, expected: 'resigning' },
        { name: 'before the day, excused', resignedAt: before, setup: setExcused, expected: 'resigning' },
        { name: 'before the day, neither', resignedAt: before, setup: undefined, expected: 'resigning' },
        { name: 'on the day, inspected', resignedAt: sameDay, setup: setInspected, expected: 'resigning' },
        { name: 'on the day, excused', resignedAt: sameDay, setup: setExcused, expected: 'resigning' },
        { name: 'on the day, neither', resignedAt: sameDay, setup: undefined, expected: 'resigning' },
        { name: 'after the day, inspected', resignedAt: after, setup: setInspected, expected: 'inspected' },
        { name: 'after the day, excused', resignedAt: after, setup: setExcused, expected: 'excused' },
        { name: 'after the day, neither', resignedAt: after, setup: undefined, expected: 'missing' },
        // timestamps are stored in UTC, the inspection date is the German day (UTC+2 in summer)
        { name: '00:30 local time on the day', resignedAt: '2023-08-12T22:30:00.000Z', setup: undefined, expected: 'resigning' },
        { name: '00:30 local time on the next day', resignedAt: '2023-08-13T22:30:00.000Z', setup: undefined, expected: 'missing' },
    ])('resigned $name: $expected in report, list and history', async ({ resignedAt, setup, expected }) => {
        await setResignedAt(resignedAt);
        await createProcess(resignedAt);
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

    it.each([
        { name: 'process finished before the day', finishedAt: before, expected: undefined },
        { name: 'process finished on the day', finishedAt: sameDay, expected: 'resigned' },
        { name: 'process finished after the day', finishedAt: after, expected: 'resigning' },
        { name: 'direct resignation without a process', finishedAt: undefined, expected: undefined },
    ])('resigned before the day, $name: $expected, also if inspected or excused', async ({ finishedAt, expected }) => {
        const getStates = async () => [
            (await getReport()).cadetList.find(c => c.cadet.id === cadetId)?.attendanceStatus,
            await getHistoryState(),
        ];
        await setResignedAt('2023-08-11T10:00:00.000Z');
        if (finishedAt) await createProcess('2023-08-11T10:00:00.000Z', finishedAt);

        expect(await getStates()).toEqual([expected, expected]);
        await setExcused();
        expect(await getStates()).toEqual([expected, expected]);
        await setInspected();
        expect(await getStates()).toEqual([expected, expected]);
    });

    it.each([
        { name: 'inspected', setup: setInspected },
        { name: 'excused', setup: setExcused },
        { name: 'neither', setup: undefined },
    ])('resigned directly on the day, $name: resigned', async ({ setup }) => {
        await setResignedAt(sameDay);
        await setup?.();
        const report = await getReport();
        expect(report.cadetList.find(c => c.cadet.id === cadetId)?.attendanceStatus).toBe('resigned');
        expect(report.cadetList).toHaveLength(report.activeCadets + report.resignedCadets);
        expect(await getHistoryState()).toBe('resigned');
    });

    it('an inspected member who starts resigning that day leaves all numbers of the active members', async () => {
        // the process in the test data starts on the day its member does, as in the app
        await prisma.resignationProcess.update({
            where: { id: ids.resignationProcessIds[0] },
            data: { createdAt: new Date('2023-08-11T09:45:25.000Z') },
        });
        // nothing required: the uniform of every inspected member is complete, unless all items were returned
        await prisma.uniformType.updateMany({ where: { fk_assosiation: ids.fk_assosiation }, data: { issuedDefault: 0 } });
        await setInspected();
        const [reportBefore, summaryBefore] = [await getReport(), await getSummary()];

        await setResignedAt(sameDay);
        await createProcess(sameDay);
        const report = await getReport();
        expect(report).toMatchObject({
            activeCadets: reportBefore.activeCadets - 1,
            cadetsInspected: reportBefore.cadetsInspected - 1,
            missingCadets: reportBefore.missingCadets,
            resignedCadets: reportBefore.resignedCadets + 1,
        });
        // the members listed as resigning are the ones in the resignation figures
        const listed = (r: InspectionReview, status: string) => r.cadetList.filter(c => c.attendanceStatus === status).length;
        expect(report.resignedCadets).toBe(report.resignationsOpenBefore + report.resignationsStarted);
        expect([listed(report, 'resigning'), listed(report, 'resigned')]).toEqual([report.resignationsActive, report.resignationsFinished]);

        // finished on the same day
        await prisma.resignationProcess.update({ where: { cadetId }, data: { finishedAt: new Date(sameDay) } });
        const finished = await getReport();
        expect(finished).toMatchObject({ resignedCadets: report.resignedCadets, activeCadets: report.activeCadets, resignationsFinished: 1 });
        expect([listed(finished, 'resigning'), listed(finished, 'resigned')]).toEqual([finished.resignationsActive, 1]);

        // the stored uniform state does not count for the percentage any more
        const complete = (s: ClosedInspectionSummary) => Math.round(s.uniformCompletePercent * s.cadetsInspected / 100);
        const summary = await getSummary();
        expect(complete(summaryBefore)).toBeGreaterThan(0);
        expect(summary.cadetsInspected > 0 ? complete(summary) : 0).toBe(complete(summaryBefore) - 1);

        const { result: history } = await runServerActionTest(getInspectionsByCadet({ cadetId }));
        expect((history as CadetInspectionHistoryRow[]).find(i => i.id === inspectionId)?.uniformComplete).toBeNull();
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

    describe('open before, started, finished and open after the inspection day', () => {
        const figures = async () => {
            const { resignationsOpenBefore: before, resignationsStarted: started, resignationsFinished: finished, resignationsActive: after } = await getReport();
            expect(before + started).toBe(finished + after);
            return [before, started, finished, after];
        };
        const day = (date: string) => new Date(`${date}T10:00:00.000Z`);
        const finishOn = (date: string) => prisma.resignationProcess.update({ where: { id: processId }, data: { finishedAt: day(date) } });

        it('process from before', async () => {
            expect(await figures()).toEqual([1, 0, 0, 1]);
            await finishOn('2023-08-13');
            expect(await figures()).toEqual([1, 0, 1, 0]);
            await finishOn('2023-08-14');
            expect(await figures()).toEqual([1, 0, 0, 1]);
            await finishOn('2023-08-12');
            expect(await figures()).toEqual([0, 0, 0, 0]);
        });

        it('process started on the day, still running or finished directly', async () => {
            const { templateId } = await prisma.resignationProcess.findUniqueOrThrow({ where: { id: processId } });
            await setResignedAt('2023-08-13T10:00:00.000Z');
            const { id } = await prisma.resignationProcess.create({
                data: { cadetId, templateId, fk_assosiation: ids.fk_assosiation, createdAt: day('2023-08-13') },
            });
            expect(await figures()).toEqual([1, 1, 0, 2]);
            await prisma.resignationProcess.update({ where: { id }, data: { finishedAt: day('2023-08-13') } });
            expect(await figures()).toEqual([1, 1, 1, 1]);
        });

        it('direct resignation without a process', async () => {
            await prisma.cadet.update({ where: { id: cadetId }, data: { status: 'RESIGNED', resignedAt: day('2023-08-13') } });
            expect(await figures()).toEqual([1, 1, 1, 1]);
        });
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

    it('uniform state of a member: complete, incomplete or returned', async () => {
        const getState = async () => (await getReport()).cadetList.find(c => c.cadet.id === cadetId)?.uniformState;
        expect(await getState()).toBe('complete'); // nothing required, never had an item

        await setDefault(plainType, 1);
        expect(await getState()).toBe('incomplete'); // never had an item

        const { id } = await issue(plainItem);
        expect(await getState()).toBe('complete');

        await prisma.uniformIssued.update({ where: { id }, data: { dateReturned: new Date('2023-08-13') } });
        expect(await getState()).toBe('returned');

        await issue(genItem);
        expect(await getState()).toBe('incomplete'); // still has an item, but not the required one

        // the value stored by the inspection is not used
        await setInspected();
        expect(await getState()).toBe('incomplete');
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

describe('members missing three and four times in a row', () => {
    it('needs every one of the last inspections', async () => {
        await prisma.cadet.update({ where: { id: cadetId }, data: { createdAt: new Date('2020-01-01') } });
        await prisma.cadetInspection.deleteMany({ where: { fk_cadet: cadetId } });
        const getCounts = async () => {
            const { missingTwiceCadets, missingThreeTimesCadets, missingFourTimesCadets } = await getReport();
            return [missingTwiceCadets, missingThreeTimesCadets, missingFourTimesCadets];
        };
        const [twice, three, four] = await getCounts();
        expect([three, four]).toEqual([0, 0]); // only two inspections so far

        const addInspection = (date: string) => prisma.inspection.create({
            data: { fk_assosiation: ids.fk_assosiation, date, name: date, timeStart: '08:00', timeEnd: '10:00' },
        });
        // only this member existed at that time
        await prisma.cadet.updateMany({
            where: { fk_assosiation: ids.fk_assosiation, id: { not: cadetId } },
            data: { createdAt: new Date('2023-06-01') },
        });
        const third = await addInspection('2022-05-01');
        expect(await getCounts()).toEqual([twice, 1, 0]);
        await addInspection('2022-04-01');
        expect(await getCounts()).toEqual([twice, 1, 1]);

        await prisma.deregistration.create({ data: { fk_cadet: cadetId, fk_inspection: third.id } });
        expect(await getCounts()).toEqual([twice, 0, 0]);
    });
});

describe('deficiencies by type', () => {
    it.each([0, 1])('add up to the totals for inspection %i, without other organisations', async (index) => {
        const { result } = await runServerActionTest(getClosedInspectionReport({ inspectionId: ids.inspectionIds[index] }));
        const report = result as InspectionReview;
        const sum = (key: 'active' | 'created' | 'resolved') => report.deficiencyTypeCounts.reduce((total, t) => total + t[key], 0);

        expect(report.activeDeficiencies).toBeGreaterThan(0);
        expect(sum('active')).toBe(report.activeDeficiencies);
        expect(sum('created')).toBe(report.newDeficiencies);
        expect(sum('resolved')).toBe(report.resolvedDeficiencies);
        expect(report.activeUniformDeficiencies + report.activeCadetDeficiencies).toBe(report.activeDeficiencies);
        expect(report.activeUniformDeficiencies)
            .toBe(report.activeDeficiencyList.filter(d => d.deficiencyType.dependent === 'uniform').length);
        expect(report.deficiencyTypeCounts.every(t => ids.deficiencyTypeIds.includes(t.id))).toBe(true);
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
