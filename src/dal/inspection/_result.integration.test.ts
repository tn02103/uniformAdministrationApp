import { getCadetLastInspectionDate } from "@/actions/cadet/data";
import { getPersonnelListOverviewData } from "@/dal/cadet/getPersonnelListOverviewData";
import { cancelResignationProcess } from "@/dal/cadet/resignation/process";
import dayjs from "@/lib/dayjs";
import { prisma } from "@/lib/db";
import { ClosedInspectionSummary, InspectionReview } from "@/types/deficiencyTypes";
import { CadetInspectionHistoryRow } from "@/types/inspectionTypes";
import { PersonnelListCadet } from "@/types/globalCadetTypes";
import { sendInspectionReviewMail } from "@/lib/email/inspectionReview";
import { vi } from "vitest";
import { staticData, wrongAssosiation } from "../../../vitest/setup-dal-integration";
import { runServerActionTest } from "../_helper/testHelper";
import { getInspectionsByCadet } from "./cadet/getHistory";
import { saveCadetInspection } from "./cadet/save";
import { getClosedInspectionList } from "./closed/get";
import { getClosedInspectionReport } from "./closed/getReport";
import { startInspection } from "./start";
import { getCadetIdList } from "./state";
import { stopInspection } from "./stop";

vi.mock('@/lib/email/inspectionReview', () => ({ sendInspectionReviewMail: vi.fn() }));

const { ids } = staticData;
const org = ids.fk_assosiation;
/** planned for today */
const inspectionId = ids.inspectionIds[4];
// 6, 7 and 9 are deregistered for the inspection of today, 10 is resigning
const [inspectedId, missingId, excusedId, resigningId] = [0, 1, 6, 10].map(i => ids.cadetIds[i]);

const unwrap = async <T>(promise: Promise<T>): Promise<T> => {
    const { success, result } = await runServerActionTest(promise);
    expect(success, String(result)).toBeTruthy();
    return result;
};
const inspect = (cadetId: string) => unwrap(saveCadetInspection({
    cadetId, oldDeficiencyList: [], newDeficiencyList: [],
}));
const start = () => unwrap(startInspection());
const close = () => unwrap(stopInspection({ id: inspectionId, time: '23:59' }));
const getRows = (id = inspectionId) => prisma.cadetInspection.findMany({
    where: { fk_inspection: id },
    orderBy: { fk_cadet: 'asc' },
});
const getRow = async (cadetId: string) => (await getRows()).find(r => r.fk_cadet === cadetId);
const getReport = () => unwrap(getClosedInspectionReport({ inspectionId })) as Promise<InspectionReview>;
const getHistory = (cadetId: string) => unwrap(getInspectionsByCadet({ cadetId })) as Promise<CadetInspectionHistoryRow[]>;
/** everything that is shown about the closed inspection */
const getShown = async () => ({
    // the lists have no defined order, the views sort them
    report: await getReport().then(report => ({
        ...report,
        cadetList: report.cadetList.toSorted((a, b) => a.cadet.id.localeCompare(b.cadet.id)),
        activeDeficiencyList: report.activeDeficiencyList.toSorted((a, b) => a.id.localeCompare(b.id)),
    })),
    summary: (await unwrap(getClosedInspectionList()) as ClosedInspectionSummary[]).find(i => i.id === inspectionId),
    history: (await getHistory(inspectedId)).find(i => i.id === inspectionId),
});

beforeEach(async () => {
    await prisma.inspection.update({ where: { id: inspectionId }, data: { timeStart: '00:00' } });
});
afterEach(() => staticData.resetData());

describe('closing an inspection', () => {
    it('saves one row with a result for every member who counts, not only for the inspected ones', async () => {
        await inspect(inspectedId);
        expect(await getRows()).toMatchObject([{ fk_cadet: inspectedId, status: 'inspected', activeDeficiencies: null }]);

        await close();

        const rows = await getRows();
        const { cadetList } = await getReport();
        expect(rows).toHaveLength(cadetList.length);
        expect(rows.every(r => r.uniformState !== null && r.missingItems !== null && r.reserveItems !== null
            && r.activeDeficiencies !== null && r.createdDeficiencies !== null && r.resolvedDeficiencies !== null)).toBe(true);
        expect(await getRow(inspectedId)).toMatchObject({ status: 'inspected', inspector: 'mana' });
        const notInspected = { inspector: null };
        expect(await getRow(missingId)).toMatchObject({ status: 'missing', ...notInspected });
        expect(await getRow(excusedId)).toMatchObject({ status: 'excused', ...notInspected });
        expect(await getRow(resigningId)).toMatchObject({ status: 'resigning', ...notInspected });
    });

    it('saves the numbers of missing items, reserve items and deficiencies', async () => {
        await prisma.uniformIssued.deleteMany({ where: { fk_cadet: missingId } });
        await prisma.uniformType.updateMany({ where: { fk_assosiation: org }, data: { issuedDefault: 0 } });
        await prisma.uniformType.update({ where: { id: ids.uniformTypeIds[2] }, data: { issuedDefault: 3 } });
        await prisma.uniform.update({ where: { id: ids.uniformIds[2][0] }, data: { isReserve: true, recdelete: null } });
        await prisma.uniformIssued.deleteMany({ where: { fk_uniform: ids.uniformIds[2][0] } });
        await prisma.uniformIssued.create({ data: { fk_cadet: missingId, fk_uniform: ids.uniformIds[2][0], dateIssued: new Date('2023-01-01') } });
        await prisma.deficiency.deleteMany({ where: { type: { fk_assosiation: org } } });
        const deficiency = {
            fk_deficiencyType: ids.deficiencyTypeIds[0], fk_cadet: missingId, description: 'test', comment: '',
            userCreated: 'mana', userUpdated: 'mana',
        };
        const today = new Date(dayjs().format('YYYY-MM-DD'));
        await prisma.deficiency.createMany({
            data: [
                { ...deficiency, dateCreated: new Date('2023-01-01') },
                { ...deficiency, dateCreated: today, fk_inspection_created: inspectionId },
                { ...deficiency, dateCreated: new Date('2023-01-01'), dateResolved: today, fk_inspection_resolved: inspectionId },
            ],
        });

        await close();

        expect(await getRow(missingId)).toMatchObject({
            uniformState: 'incomplete', missingItems: 2, reserveItems: 1,
            activeDeficiencies: 2, createdDeficiencies: 1, resolvedDeficiencies: 1,
        });
    });

    it('sends the saved result by email', async () => {
        vi.mocked(sendInspectionReviewMail).mockClear();
        await inspect(inspectedId);
        await close();
        expect(sendInspectionReviewMail).toHaveBeenCalledTimes(1);
        expect(vi.mocked(sendInspectionReviewMail).mock.calls[0][1]).toEqual(await getReport());
    });

    it('does not save members of another organisation', async () => {
        await close();
        const foreign = await prisma.cadetInspection.count({
            where: { fk_inspection: inspectionId, cadet: { fk_assosiation: { not: org } } },
        });
        expect(foreign).toBe(0);
        expect(await prisma.cadetInspection.count({
            where: { fk_inspection: wrongAssosiation.ids.inspectionIds[4] },
        })).toBe(0);
    });

    it('does not count an inspected member whose resignation was finished before the day', async () => {
        await inspect(inspectedId);
        await prisma.cadet.update({ where: { id: inspectedId }, data: { status: 'RESIGNED', resignedAt: new Date('2023-01-01') } });
        await close();

        expect((await getReport()).cadetList.some(c => c.cadet.id === inspectedId)).toBe(false);
        expect(await getRow(inspectedId)).toMatchObject({ status: 'resigned', uniformState: null });
    });

    it('rejects a member saved at the same moment, so no row without a result is left', async () => {
        let save: ReturnType<typeof runServerActionTest> | undefined;
        await prisma.$transaction(async (client) => {
            await client.inspection.update({ where: { id: inspectionId }, data: { timeEnd: '23:59' } });
            save = runServerActionTest(saveCadetInspection({
                cadetId: inspectedId, oldDeficiencyList: [], newDeficiencyList: [],
            }));
            // still sees the running inspection, and then has to wait for this transaction
            await new Promise(resolve => setTimeout(resolve, 500));
        });
        const { success, result } = await save!;
        expect(success).toBe(false);
        expect(String(result)).toMatch(/the inspection was closed/);
        expect(await getRow(inspectedId)).toBeUndefined();
    });
});

describe('a closed inspection does not change any more', () => {
    beforeEach(async () => {
        await inspect(inspectedId);
        await close();
    });

    it.each([
        {
            name: 'issuedDefault',
            change: () => prisma.uniformType.updateMany({ where: { fk_assosiation: org }, data: { issuedDefault: 9 } }),
        },
        {
            name: 'issuedDefault to nothing required',
            change: () => prisma.uniformType.updateMany({ where: { fk_assosiation: org }, data: { issuedDefault: 0 } }),
        },
        {
            name: 'reserve flag of the items',
            change: () => prisma.uniform.updateMany({ where: { type: { fk_assosiation: org } }, data: { isReserve: true } }),
        },
        {
            name: 'reserve flag of the generations',
            change: () => prisma.uniformGeneration.updateMany({ where: { type: { fk_assosiation: org } }, data: { isReserve: true } }),
        },
        {
            name: 'a deregistration added later',
            change: () => prisma.deregistration.create({ data: { fk_cadet: missingId, fk_inspection: inspectionId } }),
        },
    ])('$name', async ({ change }) => {
        const before = await getShown();
        await change();
        expect(await getShown()).toEqual(before);

        // the change does matter: closing the inspection again shows it
        await start();
        await close();
        expect(await getShown()).not.toEqual(before);
    });
});

describe('reopening an inspection', () => {
    it('keeps only the rows of inspected members', async () => {
        await inspect(inspectedId);
        const before = await getRow(inspectedId);
        await close();
        await start();
        expect(await getRows()).toEqual([before]);
    });

    it('keeps the row of an inspected member who resigned', async () => {
        await inspect(inspectedId);
        await prisma.cadet.update({ where: { id: inspectedId }, data: { status: 'RESIGNED', resignedAt: new Date() } });
        await close();
        expect(await getRow(inspectedId)).toMatchObject({ status: 'resigned' });
        await start();
        expect(await getRows()).toMatchObject([{ fk_cadet: inspectedId, status: 'inspected', inspector: 'mana' }]);
    });

    it('closing it again saves the same result, and everything that changed in between', async () => {
        await inspect(inspectedId);
        await close();
        const before = await getShown();

        await start();
        await close();
        expect(await getShown()).toEqual(before);

        await start();
        await inspect(missingId);
        await inspect(excusedId);
        await close();
        const { report } = await getShown();
        expect(report).toMatchObject({
            activeCadets: before.report.activeCadets,
            cadetsInspected: before.report.cadetsInspected + 2,
            missingCadets: before.report.missingCadets - 1,
            deregisteredCadets: before.report.deregisteredCadets - 1,
        });
        expect(new Set((await getRows()).map(r => r.fk_cadet)).size).toBe(report.cadetList.length);
        expect(await getRows()).toHaveLength(report.cadetList.length);
    });

    it('has no report until it is closed again', async () => {
        await close();
        await start();
        const { success } = await runServerActionTest(getClosedInspectionReport({ inspectionId }));
        expect(success).toBe(false);
    });

    it('does not touch other inspections', async () => {
        const before = await getRows(ids.inspectionIds[1]);
        await close();
        await start();
        expect(await getRows(ids.inspectionIds[1])).toEqual(before);
    });
});

describe('members who were not inspected', () => {
    const today = dayjs().format('YYYY-MM-DD');
    const getList = (include = {}) =>
        unwrap(getPersonnelListOverviewData({ orderBy: 'lastname', asc: true, include })) as Promise<PersonnelListCadet[]>;

    it('are not shown as inspected anywhere', async () => {
        await inspect(inspectedId);
        await close();

        const list = await getList();
        const lastInspection = (id: string) => list.find(c => c.id === id)?.lastInspection;
        expect(lastInspection(inspectedId)).toBe(today);
        // cadet[1] was last inspected in the second closed inspection, cadet[6] in the first one
        expect(lastInspection(missingId)).toBe('2023-08-13');
        expect(lastInspection(excusedId)).toBe('2023-06-18');
        expect(await unwrap(getCadetLastInspectionDate(missingId))).toEqual({ date: '2023-08-13' });

        const { cadetList, cadetsInspected } = await getReport();
        expect(cadetsInspected).toBe(1);
        expect(cadetList.find(c => c.cadet.id === missingId)?.lastInspection?.date).toBe('2023-08-13');
        for (const [id, status] of [[missingId, 'missing'], [excusedId, 'excused'], [resigningId, 'resigning']]) {
            expect((await getHistory(id)).find(i => i.id === inspectionId))
                .toMatchObject({ attendanceState: status, uniformComplete: null });
        }
    });

    it.each([[0, true], [99, false]])('the personnel list shows the calculated uniform while the inspection is running (%i items required)', async (issuedDefault, expected) => {
        await prisma.uniformType.updateMany({ where: { fk_assosiation: org }, data: { issuedDefault } });
        await inspect(missingId);
        expect((await getList({ inspected: true, deregistered: true })).find(c => c.id === missingId))
            .toMatchObject({ lastInspection: today, uniformComplete: expected });
    });

    it('an inspection during a resignation that is cancelled later still is the last inspection', async () => {
        await prisma.cadet.update({ where: { id: missingId }, data: { status: 'RESIGNING', resignedAt: new Date() } });
        const { id } = await prisma.resignationProcess.create({
            data: { cadetId: missingId, templateId: ids.resignationProcessTemplateIds[0], fk_assosiation: org },
        });
        await inspect(missingId);
        await close();
        expect(await getRow(missingId)).toMatchObject({ status: 'resigning', inspector: 'mana' });

        await unwrap(cancelResignationProcess({ resignationProcessId: id }));

        expect((await getList()).find(c => c.id === missingId)).toMatchObject({ lastInspection: today, uniformComplete: true });
        expect(await unwrap(getCadetLastInspectionDate(missingId))).toEqual({ date: today });
        // the saved result itself stays as it was on that day
        const member = (await getReport()).cadetList.find(c => c.cadet.id === missingId);
        expect(member).toMatchObject({ attendanceStatus: 'resigning', lastInspection: { date: today } });
    });

    it('are listed as still to be inspected after reopening', async () => {
        await inspect(inspectedId);
        await close();
        await start();

        expect(await unwrap(getCadetIdList())).toEqual([inspectedId]);
        const openIds = (await getList({ deregistered: true })).map(c => c.id);
        expect(openIds).toContain(missingId);
        expect(openIds).not.toContain(inspectedId);
    });
});

it('contains no names, so an anonymised member is anonymous in old reports', async () => {
    await close();
    await prisma.cadet.update({ where: { id: missingId }, data: { firstname: 'xxxx', lastname: 'xxxx', status: 'DELETED' } });
    const member = (await getReport()).cadetList.find(c => c.cadet.id === missingId);
    expect(member).toMatchObject({ cadet: { firstname: 'xxxx', lastname: 'xxxx' }, attendanceStatus: 'missing' });
});
