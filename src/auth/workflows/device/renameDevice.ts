import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { RenameDeviceInput, renameDeviceSchema } from "@/zod/auth";
import { Devices } from "../../data";

/**
 * Renames a device of the current user.
 *
 * @param data - `deviceId` of the device and its new `name` (trimmed, at most 50 characters).
 * @throws {Error} If the device does not exist, was removed, or belongs to another user.
 */
export const renameDevice = (data: RenameDeviceInput): Promise<void> =>
    genericSAValidator(AuthRole.user, data, renameDeviceSchema)
        .then(async ([user, { deviceId, name }]) => {
            const renamed = await Devices.rename({ deviceId, userId: user.id, organisationId: user.organisationId }, name);
            if (!renamed) {
                throw new Error("Device not found");
            }
        });
