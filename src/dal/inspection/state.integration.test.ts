 
import { getInspectionState } from "@/dal/inspection/state";
import { prisma } from "@/lib/db";
import { staticData,  } from "../../../vitest/setup-dal-integration";
import dayjs from "@/lib/dayjs";

const inspectionIds = staticData.ids.inspectionIds;
afterEach(() => staticData.cleanup.inspection());

describe('getInspectionState', () => {
    it('validate none of interest', async () => {
        // SETUP
        await prisma.inspection.delete({
            where: { id: inspectionIds[4] }
        }); // remove todays inspection

        // TEST
        const result: any = await getInspectionState();
        expect(result.active).toBeFalsy();
        expect(result.state).toEqual('none');
        expect(result.id).toBeUndefined();
        expect(result.date).toBeUndefined();
    });
    it('planned today', async () => {
        const result: any = await getInspectionState();
        expect(result.active).toBeFalsy();
        expect(result.state).toBe('planned');
        expect(result.id).toBeUndefined();
        expect(result.date).toBeUndefined();
    })
    it('active', async () => {
        // SETUP
        await prisma.inspection.update({
            where: { id: inspectionIds[4] },
            data: { timeStart: "14:00" }
        });

        // TESTS
        const result: any = await getInspectionState();
        expect(result.active).toBeTruthy();
        expect(result.state).toEqual('active');
        expect(result.id).toEqual(staticData.data.inspections[4].id);
        expect(dayjs().isSame(result.date, "day")).toBeTruthy();
        expect(result.inspectedCadets).toBe(0);
        expect(result.activeCadets).toBe(9);
        expect(result.deregistrations).toBe(3);
    })
    it('active: members resigning today are no longer active, also if excused or inspected', async () => {
        // SETUP: deregistered cadet[9] starts resigning, cadet[0] resigned, cadet[1] starts resigning after the inspection
        await prisma.inspection.update({
            where: { id: inspectionIds[4] },
            data: { timeStart: "14:00" }
        });
        await prisma.cadet.update({ where: { id: staticData.ids.cadetIds[9] }, data: { status: 'RESIGNING', resignedAt: new Date() } });
        await prisma.cadet.update({ where: { id: staticData.ids.cadetIds[0] }, data: { status: 'RESIGNED', resignedAt: new Date() } });
        await prisma.cadet.update({ where: { id: staticData.ids.cadetIds[1] }, data: { status: 'RESIGNING', resignedAt: new Date() } });
        await prisma.cadetInspection.create({
            data: { fk_cadet: staticData.ids.cadetIds[1], fk_inspection: inspectionIds[4], uniformComplete: true, inspector: 'mana' },
        });

        try {
            const result: any = await getInspectionState();
            expect(result.activeCadets).toBe(6);
            expect(result.inspectedCadets).toBe(0);
            // cadet[6] and cadet[7]; cadet[8] was deleted before today
            expect(result.deregistrations).toBe(2);
            // the three above and cadet[10], whose process is still running
            expect(result.resignedCadets).toBe(4);
        } finally {
            await staticData.cleanup.cadet();
        }
    })
    it('finished today', async () => {
        // SETUP
        await prisma.inspection.update({
            where: { id: inspectionIds[4] },
            data: {
                timeStart: "12:00",
                timeEnd: "15:00",
            }
        });

        // TEST
        const result: any = await getInspectionState();
        expect(result.active).toBeFalsy();
        expect(result.state).toBe("finished");
        expect(result.id).toBeUndefined();
        expect(result.date).toBeUndefined();
    });
    it('unfinished today', async () => {
        // SETUP
        await prisma.inspection.update({
            where: { id: inspectionIds[2] },
            data: {
                timeStart: "12:00",
            }
        });

        // TEST
        const result: any = await getInspectionState();
        expect(result.active).toBeFalsy();
        expect(result.state).toBe("unfinished");
        expect(result.id).toEqual(inspectionIds[2]);
        expect(result.date).toBeUndefined();
    });
});
