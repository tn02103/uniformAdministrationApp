import { genericSANoDataValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";

/**
 * Returns the two-factor-authentication rule of the caller's organisation.
 * @returns The organisation-wide `twoFactorAuthRule`.
 */
export const getMfaConfig = async () =>
    genericSANoDataValidator(AuthRole.admin).then(([{ organisationId }]) =>
        prisma.organisationConfiguration.findUniqueOrThrow({
            where: { organisationId },
            select: { twoFactorAuthRule: true },
        })
    );
