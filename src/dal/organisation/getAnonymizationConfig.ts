import { genericSANoDataValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";

export const getAnonymizationConfig = async () =>
    genericSANoDataValidator(AuthRole.admin).then(([{ organisationId }]) =>
        prisma.organisationConfiguration.findUniqueOrThrow({
            where: { organisationId },
            select: {
                resignationProcessEnabled: true,
                anonymizationMode: true,
                anonymizationDelayDays: true,
            },
        })
    );
