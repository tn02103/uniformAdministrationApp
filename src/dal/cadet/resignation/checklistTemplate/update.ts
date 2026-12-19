import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { updateReturnChecklistTemplateSchema, UpdateReturnChecklistTemplateInput } from "@/zod/resignationProcess";
import { __unsecuredGetResignationProcessTemplateList } from "../processTemplate/get";

/**
 * Updates a checklist template item's label. Existing processes keep their own copy of the label.
 * Use changeReturnChecklistTemplateSortOrder to change sort order.
 * Verifies the item belongs to the caller's organisation before updating.
 * @param data id, label
 * @returns the updated list of ResignationProcessTemplates with checklist items
 */
export const update = (data: UpdateReturnChecklistTemplateInput) =>
    genericSAValidator(
        AuthRole.admin,
        data,
        updateReturnChecklistTemplateSchema,
    ).then(([{ assosiation }, { id, label }]) =>
        prisma.$transaction(async (client) => {
            await client.resignationChecklistItemTemplate.findUniqueOrThrow({
                where: { id, fk_assosiation: assosiation, processTemplate: { deletedAt: null } },
            });

            await client.resignationChecklistItemTemplate.update({
                where: { id },
                data: {
                    label,
                },
            });

            return __unsecuredGetResignationProcessTemplateList(assosiation, client);
        })
    );
