import { deleteInspection } from "@/dal/inspection/planned/delete";
import { prisma } from "@/lib/db";
import { staticData, wrongAssosiation } from "../../../../vitest/setup-dal-integration";

afterEach(async () => {
    await staticData.cleanup.inspection();
});

describe('deleteInspection', () => {
    it('deletes inspection', async () => {
        const result = await deleteInspection(staticData.ids.inspectionIds[3]).catch(e => e);
        expect(Array.isArray(result)).toBeTruthy();
        expect(result).toHaveLength(2);
        
        const dbData = await prisma.inspection.findUnique({ where: { id: staticData.ids.inspectionIds[3] } });
        expect(dbData).toBeNull();
    });
    it('catches started inspection', async () => {
        await prisma.inspection.update({
            where: { id: staticData.ids.inspectionIds[2] },
            data: { timeStart: "12:00" }
        });
        const result = await deleteInspection(staticData.ids.inspectionIds[2]).catch(e => e);
        expect(result.exceptionType).toBe(1);
        expect(result.message).toBe('Inspections that have been started once can not be deleted');
    });
    it('catches wrong assosiation', async () => {
        const wrongData = wrongAssosiation;
        await expect(deleteInspection(wrongData.ids.inspectionIds[3])).rejects.toBeDefined();
    });
});
