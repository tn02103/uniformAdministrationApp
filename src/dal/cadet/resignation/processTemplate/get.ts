import { genericSANoDataValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma, DbTransactionClient } from "@/lib/db";
import { ResignationProcessTemplateWithItems, resignationProcessTemplateWithItemsArgs } from "@/types/resignationProcessTypes";

/**
 * Returns all resignation process templates for the caller's organisation that are not soft deleted,
 * including their checklist items ordered by sortOrder.
 * @returns list of ResignationProcessTemplate records
 */
export const getResignationProcessTemplateList = () =>
    genericSANoDataValidator(AuthRole.inspector)
        .then(([{ organisationId }]) =>
            __unsecuredGetResignationProcessTemplateList(organisationId)
        );

export const __unsecuredGetResignationProcessTemplateList = (
    organisationId: string,
    client?: DbTransactionClient
): Promise<ResignationProcessTemplateWithItems[]> => (client ?? prisma).resignationProcessTemplate.findMany({
    ...resignationProcessTemplateWithItemsArgs,
    where: { organisationId, deletedAt: null },
});
