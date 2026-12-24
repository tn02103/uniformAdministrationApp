import { genericSANoDataValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { findUserProfile } from "../data/user";

/**
 * Returns the full profile data for the currently authenticated user.
 *
 * Includes account details, organisation config (2FA rule), verified TOTP apps
 * ordered by verification date, and registered devices.
 *
 * @returns The user's profile record, or `null` if the user no longer exists.
 */
export const getOwnProfileData = () =>
    genericSANoDataValidator(AuthRole.user)
        .then(([user]) => findUserProfile(user.id, user.organisationId));
