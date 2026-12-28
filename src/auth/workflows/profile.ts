import { genericSANoDataValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { AccessTokens, Users } from "../data";

/**
 * Returns the full profile data for the currently authenticated user.
 *
 * Includes account details, organisation config (2FA rule), verified TOTP apps
 * ordered by verification date, and all device records ordered by last use
 * (removed ones have `valid: false`). `isCurrent` marks the device of this session.
 *
 * @returns The user's profile record, or `null` if the user no longer exists.
 */
export const getOwnProfileData = () =>
    genericSANoDataValidator(AuthRole.user)
        .then(async ([user]) => {
            const [profile, { deviceId }] = await Promise.all([
                Users.findProfile(user.id, user.organisationId),
                AccessTokens.read(),
            ]);
            return profile && {
                ...profile,
                devices: profile.devices.map((device) => ({ ...device, isCurrent: device.id === deviceId })),
            };
        });
