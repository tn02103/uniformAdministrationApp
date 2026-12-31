import { cleanDataV2 } from "@/dal/_helper/testHelper";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { AnonymizationMode, CadetStatus } from "@/prisma/client";
import { staticData, wrongAssosiation } from "../../../../../vitest/setup-dal-integration";
import { ANONYMIZED_CADET_NAME } from "../../anonymization/anonymize";
import { __unsecuredProcessCadetEquipmentReturn, __unsecuredResolveCadetDeficiencies } from "./create";
import { cancelResignationProcess, completeResignationChecklistItem, completeResignationProcess, createResignationProcess, getActiveResignationProcessList, getResignedMemberlist } from "./index";

const { ids } = staticData;
const wrongOrg = wrongAssosiation;

describe('<ResignationProcess> Integration Tests', () => {
    beforeAll(async () => {
        await staticData.resetData();
        await staticData.cleanup.resignationProcess();
    });

    describe('getResignationProcessList', () => {
        it('should return members with unfinished resignation processes', async () => {
            const result = await getActiveResignationProcessList();

            expect(result).toHaveLength(1);
            const member = result.find((p) => p.id === ids.cadetIds[10]);
            expect(member).toBeDefined();
            expect(member!.resignationProcess).toBeDefined();
            expect(member!.resignationProcess!.id).toBe(ids.resignationProcessIds[0]);
            expect(member!.resignationProcess?.template.id).toBe(ids.resignationProcessTemplateIds[0]);
            expect(member!.resignationProcess!.checklistItems).toHaveLength(2);
            expect(cleanDataV2(result)).toMatchSnapshot();
        });

        it('should not return finished processes', async () => {
            await prisma.resignationProcess.update({
                where: { id: ids.resignationProcessIds[0] },
                data: { finishedAt: new Date() },
            });

            const result = await getActiveResignationProcessList();

            expect(result.find((p) => p.resignationProcess?.id === ids.resignationProcessIds[0])).toBeUndefined();

            await staticData.cleanup.resignationProcess();
        });

        it('should not return processes from another org', async () => {
            const result = await getActiveResignationProcessList();

            const wrongOrgProcessIds = wrongOrg.ids.resignationProcessIds;
            expect(result.map((p) => p.resignationProcess?.id)).not.toContain(wrongOrgProcessIds[0]);
        });

        it('should reject insufficient role', async () => {
            global.__ROLE__ = AuthRole.inspector;
            await expect(getActiveResignationProcessList()).rejects.toThrow();
            global.__ROLE__ = undefined;
        });
    });

    describe('getResignedMemberlist', () => {
        afterEach(async () => {
            await staticData.cleanup.cadet();
        });

        it('should only return RESIGNED members of the own org', async () => {
            const result = await getResignedMemberlist();
            const resultIds = result.map((m) => m.id);

            expect(resultIds).toContain(ids.cadetIds[11]); // RESIGNED with finished process
            expect(resultIds).not.toContain(ids.cadetIds[10]); // RESIGNING
            expect(resultIds).not.toContain(ids.cadetIds[8]); // DELETED
            expect(resultIds).not.toContain(ids.cadetIds[0]); // ACTIVE
            wrongOrg.ids.cadetIds.forEach((id) => expect(resultIds).not.toContain(id));
        });

        it('should keep template name, checklist labels and order after the templates were changed', async () => {
            // rename & reorder the checklist item templates, then soft delete the process template
            await prisma.resignationChecklistItemTemplate.update({
                where: { id: ids.resignationChecklistItemTemplateIds[0] },
                data: { label: 'Renamed', sortOrder: 1 },
            });
            await prisma.resignationChecklistItemTemplate.update({
                where: { id: ids.resignationChecklistItemTemplateIds[1] },
                data: { sortOrder: 0 },
            });
            await prisma.resignationProcessTemplate.update({
                where: { id: ids.resignationProcessTemplateIds[0] },
                data: { deletedAt: new Date() },
            });

            try {
                const result = await getResignedMemberlist();
                const member = result.find((m) => m.id === ids.cadetIds[11]);

                expect(member!.resignationProcess!.template.name).toBe('Standard Rückgabe');
                expect(member!.resignationProcess!.checklistItems.map(({ id, label, sortOrder, completedByUser }) => ({ id, label, sortOrder, completedByUser }))).toEqual([
                    { id: ids.resignationChecklistItemIds[2], label: 'Hose abgeben', sortOrder: 0, completedByUser: 'test4' },
                    { id: ids.resignationChecklistItemIds[3], label: 'Jacke abgeben', sortOrder: 1, completedByUser: 'test4' },
                ]);
            } finally {
                await staticData.cleanup.resignationProcessTemplate();
            }
        });

        it('should include members without a resignation process', async () => {
            await prisma.cadet.update({
                where: { id: ids.cadetIds[0] },
                data: { status: 'RESIGNED', resignedAt: new Date() },
            });

            const result = await getResignedMemberlist();
            const member = result.find((m) => m.id === ids.cadetIds[0]);

            expect(member).toBeDefined();
            expect(member!.resignationProcess).toBeNull();
        });

        it('should sort by finishedAt of the process, or resignedAt for direct resignations, newest first', async () => {
            // direct resignation: resignedAt is the finish date
            await prisma.cadet.update({
                where: { id: ids.cadetIds[0] },
                data: { status: 'RESIGNED', resignedAt: new Date('2024-01-01T10:00:00.000Z') },
            });
            // process started long ago (resignedAt 2023-08-11) but finished most recently
            await completeResignationProcess({ resignationProcessId: ids.resignationProcessIds[0] });

            const result = await getResignedMemberlist();

            expect(result.map((m) => m.id)).toEqual([
                ids.cadetIds[10], // finishedAt: now
                ids.cadetIds[0], // resignedAt: 2024-01-01
                ids.cadetIds[11], // finishedAt: 2023-11-20
            ]);
        });

        it('should reject insufficient role', async () => {
            global.__ROLE__ = AuthRole.inspector;
            await expect(getResignedMemberlist()).rejects.toThrow();
            global.__ROLE__ = undefined;
        });
    });

    describe('createResignationProcess', () => {
        it('should create a return process with all checklist item statuses', async () => {
            const cadetId = ids.cadetIds[3]; // ACTIVE cadet, no existing process

            const result = await createResignationProcess({
                cadetId,
                resignationProcessTemplateId: ids.resignationProcessTemplateIds[0],
            });

            expect(result).toBeDefined();
            expect(result.cadetId).toBe(cadetId);
            expect(result.templateId).toBe(ids.resignationProcessTemplateIds[0]);
            expect(result.finishedAt).toBeNull();

            // Verify checklist items were copied from the template
            const statuses = await prisma.resignationChecklistItem.findMany({
                where: { processId: result.id },
                orderBy: { sortOrder: 'asc' },
            });
            expect(statuses).toHaveLength(2); // template[0] has 2 checklist items
            expect(statuses.map(({ checklistTemplateId, label, sortOrder }) => ({ checklistTemplateId, label, sortOrder }))).toEqual([
                { checklistTemplateId: ids.resignationChecklistItemTemplateIds[0], label: 'Hose abgeben', sortOrder: 0 },
                { checklistTemplateId: ids.resignationChecklistItemTemplateIds[1], label: 'Jacke abgeben', sortOrder: 1 },
            ]);

            // Verify cadet status updated to RETURNING
            const cadet = await prisma.cadet.findUnique({ where: { id: cadetId } });
            expect(cadet!.status).toBe('RESIGNING');
            expect(cadet!.resignedAt).not.toBeNull();
        });

        it('should set status RESIGNED and finishedAt when created as finished', async () => {
            const cadetId = ids.cadetIds[4]; // ACTIVE cadet

            const result = await createResignationProcess({
                cadetId,
                resignationProcessTemplateId: ids.resignationProcessTemplateIds[0],
                finished: true,
            });

            expect(result.finishedAt).not.toBeNull();
            const cadet = await prisma.cadet.findUnique({ where: { id: cadetId } });
            expect(cadet!.status).toBe('RESIGNED');
            expect(cadet!.resignedAt).not.toBeNull();
        });

        it('should fail validation when resignationProcessTemplateId is missing', async () => {
            const cadetId = ids.cadetIds[4]; // ACTIVE cadet

            await expect(
                createResignationProcess({ cadetId } as never)
            ).rejects.toThrow();
        });

        it('should create a resignation process with preCheckedItemIds marking those items completed', async () => {
            const cadetId = ids.cadetIds[5]; // ACTIVE cadet
            const preCheckedId = ids.resignationChecklistItemTemplateIds[0];
            const uncheckedId = ids.resignationChecklistItemTemplateIds[1];

            const result = await createResignationProcess({
                cadetId,
                resignationProcessTemplateId: ids.resignationProcessTemplateIds[0],
                preCheckedItemIds: [preCheckedId],
            });

            const statuses = await prisma.resignationChecklistItem.findMany({
                where: { processId: result.id },
            });

            const checkedStatus = statuses.find((s) => s.checklistTemplateId === preCheckedId);
            const uncheckedStatus = statuses.find((s) => s.checklistTemplateId === uncheckedId);

            expect(checkedStatus?.completedAt).not.toBeNull();
            expect(checkedStatus?.completedByUser).toBe('mana');
            expect(uncheckedStatus?.completedAt).toBeNull();
            expect(uncheckedStatus?.completedByUser).toBeNull();
        });

        it('should throw if cadet is not ACTIVE', async () => {
            const cadetId = ids.cadetIds[10]; // RETURNING status

            await expect(
                createResignationProcess({ cadetId, resignationProcessTemplateId: ids.resignationProcessTemplateIds[0] })
            ).rejects.toThrow("Cadet is not ACTIVE");
        });

        it('should reject when the resignation process is not enabled', async () => {
            await prisma.assosiationConfiguration.update({
                where: { assosiationId: staticData.fk_assosiation },
                data: { resignationProcessEnabled: false },
            });

            await expect(
                createResignationProcess({ cadetId: ids.cadetIds[6], resignationProcessTemplateId: ids.resignationProcessTemplateIds[0] })
            ).rejects.toThrow("Resignation process is not enabled for the organisation");

            const cadet = await prisma.cadet.findUniqueOrThrow({ where: { id: ids.cadetIds[6] } });
            expect(cadet.status).toBe('ACTIVE');

            await prisma.assosiationConfiguration.update({
                where: { assosiationId: staticData.fk_assosiation },
                data: { resignationProcessEnabled: true },
            });
        });

        it('should reject a soft deleted template', async () => {
            await prisma.resignationProcessTemplate.update({
                where: { id: ids.resignationProcessTemplateIds[1] },
                data: { deletedAt: new Date() },
            });

            await expect(
                createResignationProcess({ cadetId: ids.cadetIds[6], resignationProcessTemplateId: ids.resignationProcessTemplateIds[1] })
            ).rejects.toThrow();

            const cadet = await prisma.cadet.findUniqueOrThrow({ where: { id: ids.cadetIds[6] } });
            expect(cadet.status).toBe('ACTIVE');

            await prisma.resignationProcessTemplate.update({
                where: { id: ids.resignationProcessTemplateIds[1] },
                data: { deletedAt: null },
            });
        });

        it('should reject a template from another org', async () => {
            await expect(
                createResignationProcess({
                    cadetId: ids.cadetIds[6],
                    resignationProcessTemplateId: wrongOrg.ids.resignationProcessTemplateIds[0],
                })
            ).rejects.toThrow();
        });

        it('should ignore preCheckedItemIds that do not belong to the selected template', async () => {
            const result = await createResignationProcess({
                cadetId: ids.cadetIds[6],
                resignationProcessTemplateId: ids.resignationProcessTemplateIds[0],
                preCheckedItemIds: [ids.resignationChecklistItemTemplateIds[2]], // belongs to template[1]
            });

            const items = await prisma.resignationChecklistItem.findMany({ where: { processId: result.id } });
            expect(items).toHaveLength(2);
            expect(items.map((i) => i.checklistTemplateId)).not.toContain(ids.resignationChecklistItemTemplateIds[2]);
            items.forEach((item) => expect(item.completedAt).toBeNull());
        });

        it('should store the inspectorComment', async () => {
            const result = await createResignationProcess({
                cadetId: ids.cadetIds[7],
                resignationProcessTemplateId: ids.resignationProcessTemplateIds[0],
                inspectorComment: 'Ausweis fehlt noch',
            });

            expect(result.inspectorComment).toBe('Ausweis fehlt noch');
        });

        it('should allow an inspector to start a resignation process', async () => {
            global.__ROLE__ = AuthRole.inspector;
            const result = await createResignationProcess({
                cadetId: ids.cadetIds[9],
                resignationProcessTemplateId: ids.resignationProcessTemplateIds[0],
            });
            global.__ROLE__ = undefined;

            expect(result.cadetId).toBe(ids.cadetIds[9]);
        });

        it('should not create process with cadet from wrong org', async () => {
            const wrongCadetId = wrongOrg.ids.cadetIds[0];

            await expect(
                createResignationProcess({
                    cadetId: wrongCadetId,
                    resignationProcessTemplateId: ids.resignationProcessTemplateIds[0],
                })
            ).rejects.toThrow();
        });

        it('should reject insufficient role', async () => {
            global.__ROLE__ = AuthRole.user;
            await expect(
                createResignationProcess({
                    cadetId: ids.cadetIds[3],
                    resignationProcessTemplateId: ids.resignationProcessTemplateIds[0],
                })
            ).rejects.toThrow();
            global.__ROLE__ = undefined;
        });
    });

    describe('completeResignationChecklistItem', () => {
        it('should mark a checklist item as completed', async () => {
            const resignationProcessId = ids.resignationProcessIds[0];
            const checklistItemId = ids.resignationChecklistItemIds[0];

            await completeResignationChecklistItem({
                resignationProcessId,
                checklistItemId,
                completed: true,
            });

            const status = await prisma.resignationChecklistItem.findUniqueOrThrow({
                where: { id: checklistItemId },
            });

            expect(status.completedAt).not.toBeNull();
            expect(status.completedByUser).toBe('mana');
        });

        it('should clear completion when completed=false', async () => {
            const resignationProcessId = ids.resignationProcessIds[0];
            const checklistItemId = ids.resignationChecklistItemIds[0];

            // First complete it
            await completeResignationChecklistItem({ resignationProcessId, checklistItemId, completed: true });
            // Then un-complete
            await completeResignationChecklistItem({ resignationProcessId, checklistItemId, completed: false });

            const status = await prisma.resignationChecklistItem.findUniqueOrThrow({
                where: { id: checklistItemId },
            });

            expect(status.completedAt).toBeNull();
            expect(status.completedByUser).toBeNull();
        });

        it('should update ResignationProcess.updatedAt', async () => {
            const resignationProcessId = ids.resignationProcessIds[0];

            const before = await prisma.resignationProcess.findUnique({ where: { id: resignationProcessId } });

            // Small delay to ensure timestamp difference
            await new Promise((r) => setTimeout(r, 10));

            await completeResignationChecklistItem({
                resignationProcessId,
                checklistItemId: ids.resignationChecklistItemIds[0],
                completed: true,
            });

            const after = await prisma.resignationProcess.findUnique({ where: { id: resignationProcessId } });
            expect(after!.updatedAt.getTime()).toBeGreaterThanOrEqual(before!.updatedAt.getTime());
        });

        it('should reject a checklist item that is not part of the process', async () => {
            await expect(
                completeResignationChecklistItem({
                    resignationProcessId: ids.resignationProcessIds[0],
                    checklistItemId: ids.resignationChecklistItemIds[2], // belongs to process[1]
                    completed: true,
                })
            ).rejects.toThrow("Checklist item status not found");

            const item = await prisma.resignationChecklistItem.findUniqueOrThrow({ where: { id: ids.resignationChecklistItemIds[2] } });
            expect(item.completedByUser).toBe('test4');
        });

        it('should reject a checklist template id instead of the process item id', async () => {
            await expect(
                completeResignationChecklistItem({
                    resignationProcessId: ids.resignationProcessIds[0],
                    checklistItemId: ids.resignationChecklistItemTemplateIds[0],
                    completed: true,
                })
            ).rejects.toThrow("Checklist item status not found");
        });

        it('should complete an item whose template was deleted', async () => {
            await prisma.resignationChecklistItem.update({
                where: { id: ids.resignationChecklistItemIds[1] },
                data: { checklistTemplateId: null },
            });

            await completeResignationChecklistItem({
                resignationProcessId: ids.resignationProcessIds[0],
                checklistItemId: ids.resignationChecklistItemIds[1],
                completed: true,
            });

            const item = await prisma.resignationChecklistItem.findUniqueOrThrow({ where: { id: ids.resignationChecklistItemIds[1] } });
            expect(item.completedAt).not.toBeNull();
            await staticData.cleanup.resignationProcess();
        });

        it('should reject changes to a finished process', async () => {
            await prisma.resignationProcess.update({
                where: { id: ids.resignationProcessIds[0] },
                data: { finishedAt: new Date() },
            });

            await expect(
                completeResignationChecklistItem({
                    resignationProcessId: ids.resignationProcessIds[0],
                    checklistItemId: ids.resignationChecklistItemIds[1],
                    completed: true,
                })
            ).rejects.toThrow("Resignation process is already finished");

            const item = await prisma.resignationChecklistItem.findUniqueOrThrow({
                where: { id: ids.resignationChecklistItemIds[1] },
            });
            expect(item.completedAt).toBeNull();

            await staticData.cleanup.resignationProcess();
        });

        it('should reject resignationProcessId from wrong org', async () => {
            const wrongProcessId = wrongOrg.ids.resignationProcessIds[0];

            await expect(
                completeResignationChecklistItem({
                    resignationProcessId: wrongProcessId,
                    checklistItemId: wrongOrg.ids.resignationChecklistItemIds[0],
                    completed: true,
                })
            ).rejects.toThrow();
        });

        it('should reject insufficient role', async () => {
            global.__ROLE__ = AuthRole.inspector;
            await expect(
                completeResignationChecklistItem({
                    resignationProcessId: ids.resignationProcessIds[0],
                    checklistItemId: ids.resignationChecklistItemIds[0],
                    completed: true,
                })
            ).rejects.toThrow();
            global.__ROLE__ = undefined;
        });
    });

    describe('completeResignationProcess', () => {
        it('should preserve checklist items, set finishedAt and cadet status=RESIGNED', async () => {
            const resignationProcessId = ids.resignationProcessIds[0];
            const completedItemId = ids.resignationChecklistItemTemplateIds[0];
            const unfinishedItemId = ids.resignationChecklistItemTemplateIds[1];

            await completeResignationChecklistItem({
                resignationProcessId,
                checklistItemId: ids.resignationChecklistItemIds[0], // process item of completedItemId
                completed: true,
            });

            await completeResignationProcess({ resignationProcessId });

            // Check checklist items preserved
            const statuses = await prisma.resignationChecklistItem.findMany({
                where: { processId: resignationProcessId },
            });
            const completedStatus = statuses.find((s) => s.checklistTemplateId === completedItemId);
            const unfinishedStatus = statuses.find((s) => s.checklistTemplateId === unfinishedItemId);

            expect(completedStatus?.completedAt).not.toBeNull();
            expect(completedStatus?.completedByUser).toBe('mana');
            expect(unfinishedStatus?.completedAt).toBeNull();
            expect(unfinishedStatus?.completedByUser).toBeNull();

            // Check process is finished
            const process = await prisma.resignationProcess.findUnique({ where: { id: resignationProcessId } });
            expect(process!.finishedAt).not.toBeNull();
            expect(process!.updatedAt).not.toBeNull();

            // Check cadet status
            const cadet = await prisma.cadet.findUnique({ where: { id: ids.cadetIds[10] } });
            expect(cadet!.status).toBe('RESIGNED');
            expect(cadet!.resignedAt).not.toBeNull();
            expect(cadet!.resignedAt).toEqual(staticData.data.cadets[10].resignedAt);
        });

        it('should reject an already finished process', async () => {
            // process[0] was finished by the previous test
            const before = await prisma.resignationProcess.findUniqueOrThrow({ where: { id: ids.resignationProcessIds[0] } });
            expect(before.finishedAt).not.toBeNull();

            await expect(
                completeResignationProcess({ resignationProcessId: ids.resignationProcessIds[0] })
            ).rejects.toThrow("Resignation process is already finished");

            const after = await prisma.resignationProcess.findUniqueOrThrow({ where: { id: ids.resignationProcessIds[0] } });
            expect(after.finishedAt).toEqual(before.finishedAt);
        });

        it('should reject when the cadet is not RESIGNING', async () => {
            await staticData.cleanup.resignationProcess();
            await prisma.cadet.update({
                where: { id: ids.cadetIds[10] },
                data: { status: 'ACTIVE' },
            });

            await expect(
                completeResignationProcess({ resignationProcessId: ids.resignationProcessIds[0] })
            ).rejects.toThrow("Cadet is not RESIGNING");

            const process = await prisma.resignationProcess.findUniqueOrThrow({ where: { id: ids.resignationProcessIds[0] } });
            expect(process.finishedAt).toBeNull();

            await staticData.cleanup.resignationProcess();
        });

        it('should reject resignationProcessId from wrong org', async () => {
            await expect(
                completeResignationProcess({ resignationProcessId: wrongOrg.ids.resignationProcessIds[0] })
            ).rejects.toThrow();
        });

        it('should reject insufficient role', async () => {
            global.__ROLE__ = AuthRole.inspector;
            await expect(
                completeResignationProcess({ resignationProcessId: ids.resignationProcessIds[0] })
            ).rejects.toThrow();
            global.__ROLE__ = undefined;
        });
    });
});

describe('<__unsecuredProcessCadetEquipmentReturn> Integration Tests', () => {
    beforeAll(async () => {
        await staticData.resetData();
    });

    beforeEach(async () => {
        await staticData.cleanup.uniformIssued();
        await staticData.cleanup.materialIssued();
        await staticData.cleanup.deficiencies();
    });

    // cadet[3] has:
    //   uniforms: uniformIds[0][80,81,82], uniformIds[3][5], uniformIds[1][12], uniformIds[2][57]
    //   materials: materialIds[0], materialIds[5], materialIds[7], materialIds[9]
    //   open deficiencies: deficiencyIds[7] (CadetUniform), deficiencyIds[11] (CadetMaterial)

    it('should set dateReturned on selected uniform items', async () => {
        const cadetId = ids.cadetIds[3];
        const selectedUniformIds = [ids.uniformIds[0][80], ids.uniformIds[0][81]];

        await prisma.$transaction(async (client) => {
            await __unsecuredProcessCadetEquipmentReturn(
                client, cadetId, staticData.fk_assosiation, selectedUniformIds, []
            );
        });

        const returnedEntries = await prisma.uniformIssued.findMany({
            where: { fk_cadet: cadetId, fk_uniform: { in: selectedUniformIds }, dateReturned: { not: null } },
        });
        expect(returnedEntries).toHaveLength(2);
    });

    it('should NOT delete uniform issued records even when issued today', async () => {
        const cadetId = ids.cadetIds[3];
        const uniformId = ids.uniformIds[0][80];

        // Update an existing entry to have today as the issue date
        await prisma.uniformIssued.updateMany({
            where: { fk_cadet: cadetId, fk_uniform: uniformId },
            data: { dateIssued: new Date() },
        });

        await prisma.$transaction(async (client) => {
            await __unsecuredProcessCadetEquipmentReturn(
                client, cadetId, staticData.fk_assosiation, [uniformId], []
            );
        });

        // Entry must still exist (not deleted)
        const entry = await prisma.uniformIssued.findFirst({
            where: { fk_cadet: cadetId, fk_uniform: uniformId },
        });
        expect(entry).not.toBeNull();
        expect(entry!.dateReturned).not.toBeNull();
    });

    it('should set dateReturned on selected material items', async () => {
        const cadetId = ids.cadetIds[3];
        const selectedMaterialIds = [ids.materialIds[0], ids.materialIds[5]];

        await prisma.$transaction(async (client) => {
            await __unsecuredProcessCadetEquipmentReturn(
                client, cadetId, staticData.fk_assosiation, [], selectedMaterialIds
            );
        });

        const returnedMaterials = await prisma.materialIssued.findMany({
            where: { fk_cadet: cadetId, fk_material: { in: selectedMaterialIds }, dateReturned: { not: null } },
        });
        expect(returnedMaterials).toHaveLength(2);
    });

    it('should NOT delete material issued records even when issued today', async () => {
        const cadetId = ids.cadetIds[3];
        const materialId = ids.materialIds[0];

        // Update the material issued entry to today
        await prisma.materialIssued.updateMany({
            where: { fk_cadet: cadetId, fk_material: materialId, dateReturned: null },
            data: { dateIssued: new Date() },
        });

        await prisma.$transaction(async (client) => {
            await __unsecuredProcessCadetEquipmentReturn(
                client, cadetId, staticData.fk_assosiation, [], [materialId]
            );
        });

        // Entry must still exist (not deleted)
        const entry = await prisma.materialIssued.findFirst({
            where: { fk_cadet: cadetId, fk_material: materialId },
        });
        expect(entry).not.toBeNull();
        expect(entry!.dateReturned).not.toBeNull();
    });

    it('should not affect uniform items not in the selection', async () => {
        const cadetId = ids.cadetIds[3];
        const selectedUniformIds = [ids.uniformIds[0][80]]; // only one selected
        const unselectedUniformId = ids.uniformIds[0][81];

        await prisma.$transaction(async (client) => {
            await __unsecuredProcessCadetEquipmentReturn(
                client, cadetId, staticData.fk_assosiation, selectedUniformIds, []
            );
        });

        const unselectedEntry = await prisma.uniformIssued.findFirst({
            where: { fk_cadet: cadetId, fk_uniform: unselectedUniformId, dateReturned: null },
        });
        expect(unselectedEntry).not.toBeNull(); // should still be un-returned
    });

    it('should not affect material items not in the selection', async () => {
        const cadetId = ids.cadetIds[3];
        const selectedMaterialIds = [ids.materialIds[0]]; // only one selected
        const unselectedMaterialId = ids.materialIds[5];

        await prisma.$transaction(async (client) => {
            await __unsecuredProcessCadetEquipmentReturn(
                client, cadetId, staticData.fk_assosiation, [], selectedMaterialIds
            );
        });

        const unselectedEntry = await prisma.materialIssued.findFirst({
            where: { fk_cadet: cadetId, fk_material: unselectedMaterialId, dateReturned: null },
        });
        expect(unselectedEntry).not.toBeNull(); // should still be un-returned
    });
});

describe('<__unsecuredResolveCadetDeficiencies> Integration Tests', () => {
    beforeAll(async () => {
        await staticData.resetData();
    });

    beforeEach(async () => {
        await staticData.cleanup.deficiencies();
    });

    it('should resolve all open deficiencies for the cadet', async () => {
        const cadetId = ids.cadetIds[3];

        await prisma.$transaction(async (client) => {
            await __unsecuredResolveCadetDeficiencies(
                client, cadetId, staticData.fk_assosiation, 'mana'
            );
        });

        const openDeficiencies = await prisma.deficiency.findMany({
            where: { fk_cadet: cadetId, dateResolved: null },
        });
        expect(openDeficiencies).toHaveLength(0);

        const resolvedDeficiencies = await prisma.deficiency.findMany({
            where: { fk_cadet: cadetId, dateResolved: { not: null }, userResolved: 'mana' },
        });
        expect(resolvedDeficiencies.length).toBeGreaterThan(0);
    });

    it('should link the resolved deficiencies to the running inspection', async () => {
        await prisma.inspection.update({ where: { id: ids.inspectionIds[4] }, data: { timeStart: '00:01' } });
        try {
            await prisma.$transaction((client) => __unsecuredResolveCadetDeficiencies(
                client, ids.cadetIds[3], staticData.fk_assosiation, 'mana',
            ));

            const linked = await prisma.deficiency.count({
                where: { fk_cadet: ids.cadetIds[3], fk_inspection_resolved: ids.inspectionIds[4] },
            });
            expect(linked).toBeGreaterThan(0);
        } finally {
            await staticData.cleanup.inspection();
        }
    });

    it('should not resolve deficiencies of other cadets', async () => {
        const cadetId = ids.cadetIds[3];
        const otherCadetId = ids.cadetIds[5]; // also has open deficiencies

        await prisma.$transaction(async (client) => {
            await __unsecuredResolveCadetDeficiencies(
                client, cadetId, staticData.fk_assosiation, 'mana'
            );
        });

        const otherCadetOpenDeficiencies = await prisma.deficiency.findMany({
            where: { fk_cadet: otherCadetId, dateResolved: null },
        });
        expect(otherCadetOpenDeficiencies.length).toBeGreaterThan(0);
    });
});

describe('<createResignationProcess> equipment return integration tests', () => {
    beforeAll(async () => {
        await staticData.resetData();
    });

    beforeEach(async () => {
        await staticData.cleanup.cadet();
    });

    it('should set dateReturned on selected uniform items when creating a process', async () => {
        const cadetId = ids.cadetIds[4]; // ACTIVE, has uniforms
        const selectedUniformIds = [ids.uniformIds[0][21], ids.uniformIds[0][22]];

        await createResignationProcess({
            cadetId,
            resignationProcessTemplateId: ids.resignationProcessTemplateIds[0],
            selectedUniformIds,
        });

        const returnedEntries = await prisma.uniformIssued.findMany({
            where: { fk_cadet: cadetId, fk_uniform: { in: selectedUniformIds }, dateReturned: { not: null } },
        });
        expect(returnedEntries).toHaveLength(2);

        // Non-selected items still un-returned
        const unselectedEntry = await prisma.uniformIssued.findFirst({
            where: { fk_cadet: cadetId, fk_uniform: ids.uniformIds[0][23], dateReturned: null },
        });
        expect(unselectedEntry).not.toBeNull();
    });

    it('should set dateReturned on selected material items when creating a process', async () => {
        const cadetId = ids.cadetIds[5]; // ACTIVE, has materials
        const selectedMaterialIds = [ids.materialIds[0], ids.materialIds[4]];

        await createResignationProcess({
            cadetId,
            resignationProcessTemplateId: ids.resignationProcessTemplateIds[0],
            selectedMaterialIds,
        });

        const returnedMaterials = await prisma.materialIssued.findMany({
            where: { fk_cadet: cadetId, fk_material: { in: selectedMaterialIds }, dateReturned: { not: null } },
        });
        expect(returnedMaterials).toHaveLength(2);
    });

    it('should not return uniform items issued to another cadet', async () => {
        const otherCadetsUniform = ids.uniformIds[0][80]; // issued to cadet[3]

        await createResignationProcess({
            cadetId: ids.cadetIds[4],
            resignationProcessTemplateId: ids.resignationProcessTemplateIds[0],
            selectedUniformIds: [otherCadetsUniform],
        });

        const entry = await prisma.uniformIssued.findFirst({
            where: { fk_cadet: ids.cadetIds[3], fk_uniform: otherCadetsUniform },
        });
        expect(entry).not.toBeNull();
        expect(entry!.dateReturned).toBeNull();
    });

    describe('open deficiencies', () => {
        const cadetId = ids.cadetIds[3]; // ACTIVE, has open deficiencies
        const countOpen = () => prisma.deficiency.count({ where: { fk_cadet: cadetId, dateResolved: null } });

        beforeEach(async () => {
            await staticData.cleanup.deficiencies();
        });

        it('should stay open when a process is started and be resolved when it is completed', async () => {
            const openBefore = await countOpen();
            expect(openBefore).toBeGreaterThan(0);

            const process = await createResignationProcess({
                cadetId,
                resignationProcessTemplateId: ids.resignationProcessTemplateIds[0],
            });
            expect(await countOpen()).toBe(openBefore);

            await completeResignationProcess({ resignationProcessId: process.id });
            expect(await countOpen()).toBe(0);
            expect(await prisma.deficiency.count({ where: { fk_cadet: cadetId, userResolved: 'mana' } })).toBeGreaterThanOrEqual(openBefore);
        });

        it('should be resolved when a process is created as finished', async () => {
            await createResignationProcess({
                cadetId,
                resignationProcessTemplateId: ids.resignationProcessTemplateIds[0],
                finished: true,
            });
            expect(await countOpen()).toBe(0);
        });
    });
});

describe('<cancelResignationProcess> Integration Tests', () => {
    const cadetId = ids.cadetIds[3]; // ACTIVE, has uniforms, materials and open deficiencies
    const uniformId = ids.uniformIds[0][80];
    const materialId = ids.materialIds[0];

    beforeAll(async () => {
        await staticData.resetData();
    });

    beforeEach(async () => {
        await staticData.cleanup.cadet();
        await staticData.cleanup.deficiencies();
    });

    const startProcess = () => createResignationProcess({
        cadetId,
        resignationProcessTemplateId: ids.resignationProcessTemplateIds[0],
        selectedUniformIds: [uniformId],
        selectedMaterialIds: [materialId],
    });

    it('should delete the process with its checklist items and set the cadet ACTIVE again', async () => {
        const process = await startProcess();

        await cancelResignationProcess({ resignationProcessId: process.id });

        expect(await prisma.resignationProcess.findUnique({ where: { id: process.id } })).toBeNull();
        expect(await prisma.resignationChecklistItem.count({ where: { processId: process.id } })).toBe(0);
        const cadet = await prisma.cadet.findUniqueOrThrow({ where: { id: cadetId } });
        expect(cadet.status).toBe(CadetStatus.ACTIVE);
        expect(cadet.resignedAt).toBeNull();
    });

    it('should keep returned items returned and deficiencies open', async () => {
        const openWhere = { fk_cadet: cadetId, dateResolved: null };
        const openBefore = await prisma.deficiency.count({ where: openWhere });
        expect(openBefore).toBeGreaterThan(0);
        const process = await startProcess();

        await cancelResignationProcess({ resignationProcessId: process.id });

        expect(await prisma.uniformIssued.count({ where: { fk_cadet: cadetId, fk_uniform: uniformId, dateReturned: null } })).toBe(0);
        expect(await prisma.materialIssued.count({ where: { fk_cadet: cadetId, fk_material: materialId, dateReturned: null } })).toBe(0);
        expect(await prisma.deficiency.count({ where: openWhere })).toBe(openBefore);
    });

    it('should allow to start a new process afterwards', async () => {
        const first = await startProcess();
        await cancelResignationProcess({ resignationProcessId: first.id });

        const second = await startProcess();

        expect(second.id).not.toBe(first.id);
        const cadet = await prisma.cadet.findUniqueOrThrow({ where: { id: cadetId } });
        expect(cadet.status).toBe(CadetStatus.RESIGNING);
    });

    it('should not touch other processes', async () => {
        const process = await startProcess();
        const where = { fk_assosiation: staticData.fk_assosiation, id: { not: process.id } };
        const before = await prisma.resignationProcess.findMany({ where, include: { checklistItems: true }, orderBy: { id: 'asc' } });
        expect(before.length).toBeGreaterThan(0);

        await cancelResignationProcess({ resignationProcessId: process.id });

        expect(await prisma.resignationProcess.findMany({ where, include: { checklistItems: true }, orderBy: { id: 'asc' } })).toEqual(before);
    });

    it('should reject a finished process and change nothing', async () => {
        const process = await startProcess();
        await completeResignationProcess({ resignationProcessId: process.id });
        const itemCount = await prisma.resignationChecklistItem.count({ where: { processId: process.id } });
        expect(itemCount).toBeGreaterThan(0);

        await expect(cancelResignationProcess({ resignationProcessId: process.id }))
            .rejects.toThrow("Resignation process is already finished");

        expect(await prisma.resignationChecklistItem.count({ where: { processId: process.id } })).toBe(itemCount);
        const cadet = await prisma.cadet.findUniqueOrThrow({ where: { id: cadetId } });
        expect(cadet.status).toBe(CadetStatus.RESIGNED);
    });

    it('should reject and keep the process when the cadet is not RESIGNING', async () => {
        const process = await startProcess();
        await prisma.cadet.update({ where: { id: cadetId }, data: { status: CadetStatus.RESIGNED } });

        await expect(cancelResignationProcess({ resignationProcessId: process.id }))
            .rejects.toThrow("Cadet is not RESIGNING");

        expect(await prisma.resignationProcess.findUnique({ where: { id: process.id } })).not.toBeNull();
    });

    it('should reject a process of another org', async () => {
        const resignationProcessId = wrongOrg.ids.resignationProcessIds[0];

        await expect(cancelResignationProcess({ resignationProcessId })).rejects.toThrow();

        expect(await prisma.resignationProcess.findUnique({ where: { id: resignationProcessId } })).not.toBeNull();
    });

    it('should reject insufficient role', async () => {
        const process = await startProcess();
        global.__ROLE__ = AuthRole.inspector;
        await expect(cancelResignationProcess({ resignationProcessId: process.id })).rejects.toThrow();
        global.__ROLE__ = undefined;
        expect(await prisma.resignationProcess.findUnique({ where: { id: process.id } })).not.toBeNull();
    });
});

describe('<ResignationProcess> anonymizationMode IMMEDIATELY', () => {
    beforeEach(async () => {
        await staticData.cleanup.cadet();
        await prisma.assosiationConfiguration.update({
            where: { assosiationId: staticData.fk_assosiation },
            data: { anonymizationMode: AnonymizationMode.IMMEDIATELY, resignationProcessEnabled: true },
        });
    });
    afterAll(async () => {
        await prisma.assosiationConfiguration.update({
            where: { assosiationId: staticData.fk_assosiation },
            data: { anonymizationMode: AnonymizationMode.MANUAL },
        });
        await staticData.cleanup.cadet();
    });

    it('should anonymize the cadet when the process is completed', async () => {
        await completeResignationProcess({ resignationProcessId: ids.resignationProcessIds[0] });

        const cadet = await prisma.cadet.findUniqueOrThrow({ where: { id: ids.cadetIds[10] } });
        expect(cadet.status).toBe(CadetStatus.DELETED);
        expect(cadet.firstname).toBe(ANONYMIZED_CADET_NAME);
        expect(cadet.lastname).toBe(ANONYMIZED_CADET_NAME);
        expect(cadet.deletedAt).not.toBeNull();

        const process = await prisma.resignationProcess.findUniqueOrThrow({ where: { id: ids.resignationProcessIds[0] } });
        expect(process.finishedAt).not.toBeNull();
    });

    it('should anonymize the cadet when a process is created as finished', async () => {
        const cadetId = ids.cadetIds[4];

        const result = await createResignationProcess({
            cadetId,
            resignationProcessTemplateId: ids.resignationProcessTemplateIds[0],
            inspectorComment: "personal note",
            finished: true,
        });

        const cadet = await prisma.cadet.findUniqueOrThrow({ where: { id: cadetId } });
        expect(cadet.status).toBe(CadetStatus.DELETED);
        expect(cadet.firstname).toBe(ANONYMIZED_CADET_NAME);
        expect(cadet.comment).toBe("");

        const process = await prisma.resignationProcess.findUniqueOrThrow({ where: { id: result.id } });
        expect(process.inspectorComment).toBeNull();
        expect(result.inspectorComment).toBeNull();
    });

    it('should not anonymize the cadet when a process is created unfinished', async () => {
        const cadetId = ids.cadetIds[4];

        await createResignationProcess({
            cadetId,
            resignationProcessTemplateId: ids.resignationProcessTemplateIds[0],
        });

        const cadet = await prisma.cadet.findUniqueOrThrow({ where: { id: cadetId } });
        expect(cadet.status).toBe(CadetStatus.RESIGNING);
        expect(cadet.firstname).toBe(staticData.data.cadets[4].firstname);
    });

    it.each([AnonymizationMode.MANUAL, AnonymizationMode.AFTER_DAYS])('should not anonymize on completion in mode %s', async (mode) => {
        await prisma.assosiationConfiguration.update({
            where: { assosiationId: staticData.fk_assosiation },
            data: { anonymizationMode: mode },
        });

        await completeResignationProcess({ resignationProcessId: ids.resignationProcessIds[0] });

        const cadet = await prisma.cadet.findUniqueOrThrow({ where: { id: ids.cadetIds[10] } });
        expect(cadet.status).toBe(CadetStatus.RESIGNED);
        expect(cadet.firstname).toBe(staticData.data.cadets[10].firstname);
    });
});
