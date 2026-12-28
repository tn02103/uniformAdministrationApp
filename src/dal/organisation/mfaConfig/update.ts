import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { updateMfaConfigSchema, UpdateMfaConfigInput } from "@/zod/organisation";

/**
 * Updates the two-factor-authentication rule of the caller's organisation.
 * The rule is enforced on the next login of each user (see `isMfaRequired`).
 * Needs a step-up confirmation (#824).
 * @returns The updated `twoFactorAuthRule`.
 */
export const updateMfaConfig = async (data: UpdateMfaConfigInput) =>
    genericSAValidator(
        AuthRole.admin,
        data,
        updateMfaConfigSchema,
        {},
        { requireStepUp: true },
    ).then(([{ organisationId }, { twoFactorAuthRule }]) =>
        prisma.organisationConfiguration.update({
            where: { organisationId },
            data: { twoFactorAuthRule },
            select: { twoFactorAuthRule: true },
        })
    );
