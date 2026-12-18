import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { updateMfaConfigSchema, UpdateMfaConfigInput } from "@/zod/organisation";

/**
 * Updates the two-factor-authentication rule of the caller's organisation.
 * The rule is enforced on the next login of each user (see `getUserMFAConfig`).
 * @returns The updated `twoFactorAuthRule`.
 */
export const updateMfaConfig = async (data: UpdateMfaConfigInput) =>
    genericSAValidator(
        AuthRole.admin,
        data,
        updateMfaConfigSchema,
        {}
    ).then(([{ organisationId }, { twoFactorAuthRule }]) =>
        prisma.organisationConfiguration.update({
            where: { organisationId },
            data: { twoFactorAuthRule },
            select: { twoFactorAuthRule: true },
        })
    );
