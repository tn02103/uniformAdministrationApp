import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { updateAnonymizationConfigSchema, UpdateAnonymizationConfigInput } from "@/zod/organisation";

/**
 * Updates the anonymisation and resignation-process configuration of the caller's organisation.
 * @throws {Error} When enabling the resignation process while the organisation has no process template.
 */
export const updateAnonymizationConfig = async (data: UpdateAnonymizationConfigInput) =>
    genericSAValidator(
        AuthRole.admin,
        data,
        updateAnonymizationConfigSchema,
        {}
    ).then(async ([{ organisationId }, cleanedData]) => {
        if (cleanedData.resignationProcessEnabled) {
            const templateCount = await prisma.resignationProcessTemplate.count({
                where: { organisationId, deletedAt: null },
            });
            if (templateCount === 0) {
                throw new Error("Resignation process can not be enabled without any process template");
            }
        }

        return prisma.organisationConfiguration.update({
            where: { organisationId },
            data: cleanedData,
            select: {
                resignationProcessEnabled: true,
                anonymizationMode: true,
                anonymizationDelayDays: true,
            },
        });
    });
