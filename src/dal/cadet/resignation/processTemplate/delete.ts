import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { deleteResignationProcessTemplateSchema, DeleteResignationProcessTemplateInput } from "@/zod/resignationProcess";
import { __unsecuredGetResignationProcessTemplateList } from "./get";

/**
 * Deletes a resignation process template.
 *
 * Processes are never deleted, so their history is kept:
 * - If no process references the template, it is hard deleted together with its checklist item templates.
 * - Otherwise it is soft deleted (`deletedAt` set, `defaultProcess` cleared). Its processes keep showing its name.
 *
 * Without a default template afterwards no template is preselected. If no usable template is left,
 * the resignation process is disabled for the organisation.
 * @param data id of the template to delete
 * @throws {Error} When a process using the template is not finished yet.
 * @returns the remaining (not deleted) ResignationProcessTemplates with checklist items
 */
export const deleteTemplate = (data: DeleteResignationProcessTemplateInput) =>
    genericSAValidator(
        AuthRole.admin,
        data,
        deleteResignationProcessTemplateSchema,
        { resignationProcessTemplateId: data.id }
    ).then(([{ assosiation }, { id }]) =>
        prisma.$transaction(async (client) => {
            const [activeProcessCount, processCount] = await Promise.all([
                client.resignationProcess.count({
                    where: { templateId: id, fk_assosiation: assosiation, finishedAt: null },
                }),
                client.resignationProcess.count({
                    where: { templateId: id, fk_assosiation: assosiation },
                }),
            ]);

            if (activeProcessCount > 0) {
                throw new Error("Cannot delete template with active return processes");
            }

            if (processCount > 0) {
                await client.resignationProcessTemplate.update({
                    where: { id, fk_assosiation: assosiation },
                    data: { deletedAt: new Date(), defaultProcess: false },
                });
            } else {
                await client.resignationChecklistItemTemplate.deleteMany({
                    where: { processTemplateId: id, fk_assosiation: assosiation },
                });
                await client.resignationProcessTemplate.delete({
                    where: { id, fk_assosiation: assosiation },
                });
            }

            // Without any template no process can be started, so the process flow is disabled.
            const remainingTemplateCount = await client.resignationProcessTemplate.count({
                where: { fk_assosiation: assosiation, deletedAt: null },
            });
            if (remainingTemplateCount === 0) {
                await client.assosiationConfiguration.update({
                    where: { assosiationId: assosiation },
                    data: { resignationProcessEnabled: false },
                });
            }

            return __unsecuredGetResignationProcessTemplateList(assosiation, client);
        })
    );
