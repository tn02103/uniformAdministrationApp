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
    ).then(([{ organisationId }, { id }]) =>
        prisma.$transaction(async (client) => {
            const [activeProcessCount, processCount] = await Promise.all([
                client.resignationProcess.count({
                    where: { templateId: id, organisationId, finishedAt: null },
                }),
                client.resignationProcess.count({
                    where: { templateId: id, organisationId },
                }),
            ]);

            if (activeProcessCount > 0) {
                throw new Error("Cannot delete template with active return processes");
            }

            if (processCount > 0) {
                await client.resignationProcessTemplate.update({
                    where: { id, organisationId },
                    data: { deletedAt: new Date(), defaultProcess: false },
                });
            } else {
                await client.resignationChecklistItemTemplate.deleteMany({
                    where: { processTemplateId: id, organisationId },
                });
                await client.resignationProcessTemplate.delete({
                    where: { id, organisationId },
                });
            }

            // Without any template no process can be started, so the process flow is disabled.
            const remainingTemplateCount = await client.resignationProcessTemplate.count({
                where: { organisationId, deletedAt: null },
            });
            if (remainingTemplateCount === 0) {
                await client.organisationConfiguration.update({
                    where: { organisationId },
                    data: { resignationProcessEnabled: false },
                });
            }

            return __unsecuredGetResignationProcessTemplateList(organisationId, client);
        })
    );
