import { isToday, runServerActionTest } from "@/dal/_helper/testHelper"
import { markDeleted } from "./delete"
import { staticData, wrongOrganisation } from "../../../../vitest/setup-dal-integration";
import { prisma } from "@/lib/db";

const {ids, cleanup} = staticData;
const materialId = ids.materialIds[5];
afterEach(() => cleanup.materialConfig());
it('validate delete', async () => {
    const {success} = await runServerActionTest(markDeleted(materialId));
    expect(success).toBeTruthy();

    const [issued, materialList] = await prisma.$transaction([
        prisma.materialIssued.findMany({
            where: {
                fk_material: materialId, 
                dateReturned: null,
            }
        }),
        prisma.material.findMany({
            where: {
                fk_materialGroup: ids.materialGroupIds[1],
            },
            orderBy: {typename: "asc"}
        }),
    ]);

    // validate all returned
    expect(issued).toHaveLength(0);
    // validate material deleted
    expect(materialList[1].id).toEqual(materialId);
    expect(materialList[1].recdelete).not.toBeNull();
    expect(isToday(materialList[1].recdelete!)).toBeTruthy();
    expect(materialList[1].recdeleteUser).toBe('mana');
    // validate sortOrders
    expect(materialList[0].sortOrder).toBe(0);
    expect(materialList[1].sortOrder).toBe(1);
    expect(materialList[2].sortOrder).toBe(1);
    expect(materialList[3].sortOrder).toBe(2);
});
it('should only change the sortOrder of materials in the same group', async () => {
    const getOtherMaterials = () => prisma.material.findMany({
        where: {
            fk_materialGroup: { not: ids.materialGroupIds[1] },
            materialGroup: { organisationId: { in: [staticData.organisationId, wrongOrganisation.organisationId] } },
        },
        select: { id: true, sortOrder: true },
        orderBy: { id: "asc" },
    });
    const before = await getOtherMaterials();

    const { success } = await runServerActionTest(markDeleted(materialId));
    expect(success).toBeTruthy();

    const after = await getOtherMaterials();
    expect(after).toEqual(before);
});
it('schould prevent if type is allready marked as deleted', async () => {
    const {success} = await runServerActionTest(markDeleted(ids.materialIds[10]));
    expect(success).toBeFalsy();
});
