import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { AdminGetMfaAppsInput, adminGetMfaAppsSchema } from "@/zod/auth";
import { Users } from "../../data";
import { isMfaRequired } from "./isMfaRequired";

/**
 * Admin action: returns the MFA configuration of a user of the admin's organisation.
 *
 * Admins may only view it and remove apps (`adminRemoveMfaApp`), not set up or change a second factor.
 * For their own user they use the profile page.
 *
 * @param data - `userId` of the target user.
 * @returns `mfaActive` (enabled by the user or enforced by the organisation rule, same check as the login),
 *   `default2FAMethod` (`"email"`, an app id, or `null` for no choice) and all TOTP `apps`, unverified ones included.
 * @throws {Error} If `userId` is the admin's own user.
 */
export const adminGetMfaApps = (data: AdminGetMfaAppsInput) =>
    genericSAValidator(AuthRole.admin, data, adminGetMfaAppsSchema, { userId: data.userId })
        .then(async ([admin, { userId }]) => {
            if (admin.id === userId) {
                throw new Error("Admins cannot manage the MFA of their own user with this action");
            }

            const user = await Users.findMfaConfiguration(userId, admin.organisationId);
            return {
                mfaActive: isMfaRequired({ user, organisationConfiguration: user.organisation.organisationConfiguration }),
                default2FAMethod: user.default2FAMethod,
                apps: user.twoFactorApps,
            };
        });
