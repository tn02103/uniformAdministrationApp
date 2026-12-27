import { AuthRole } from "@/lib/AuthRoles";
import type { DbUser } from "@/lib/db";
import { OrganisationConfiguration } from "@/prisma/client";

type IsMfaRequiredProps = {
    user: Pick<DbUser, "twoFAEnabled" | "role">;
    /** null if the organisation has no configuration yet: no rule, the user decides */
    organisationConfiguration: Pick<OrganisationConfiguration, "twoFactorAuthRule"> | null;
};

/**
 * Whether the login needs a second factor: enabled by the user, or enforced by the organisation rule
 * (`required` for everyone, `administrators` for role ≥ admin).
 * Depends only on this configuration (#509: no fingerprint risk levels). Trust is never derived from a device's
 * last MFA validation. Which methods the user can choose and their order: see `getLoginMfaMethods`.
 */
export const isMfaRequired = ({ user, organisationConfiguration }: IsMfaRequiredProps): boolean => {
    if (user.twoFAEnabled) {
        return true;
    }
    switch (organisationConfiguration?.twoFactorAuthRule) {
        case "required":
            return true;
        case "administrators":
            return user.role >= AuthRole.admin;
        default:
            return false;
    }
}
