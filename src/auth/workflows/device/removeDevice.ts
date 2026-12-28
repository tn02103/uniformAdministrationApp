import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { RemoveDeviceInput, removeDeviceSchema } from "@/zod/auth";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { getClientInfo } from "../../shared/request";
import { AccessTokens, AuditLogs, Db, Devices, Sessions } from "../../data";

/**
 * Removes a device of the current user: marks it invalid, ends its sessions and revokes their active refresh tokens
 * (DEVICE_REMOVED). It is logged out with its next request, and the next login on it registers a new device.
 *
 * The device of the current session cannot be removed: use the logout for it.
 *
 * @param data - `deviceId` of the device to remove.
 * @throws {Error} If it is the current device, or the device does not exist, was already removed, or belongs to another user.
 */
export const removeDevice = (data: RemoveDeviceInput): Promise<void> =>
    genericSAValidator(AuthRole.user, data, removeDeviceSchema)
        .then(async ([user, { deviceId }]) => {
            const { deviceId: currentDeviceId } = await AccessTokens.read();
            if (deviceId === currentDeviceId) {
                throw new Error("The current device cannot be removed");
            }

            const { id: userId, organisationId } = user;
            const { logData } = await getClientInfo();

            const { sessionCount, refreshTokenCount } = await Db.transaction(async (tx) => {
                // first: locks the device row, so a parallel login on this device cannot leave a valid session behind
                const removed = await Devices.invalidate(tx, { deviceId, userId, organisationId });
                if (!removed) {
                    throw new Error("Device not found");
                }
                return Sessions.end(tx, { userId, deviceId }, "DEVICE_REMOVED");
            });

            await AuditLogs.logSecurityEntry({
                ...logData,
                action: "REMOVE_DEVICE",
                debugLevel: LogDebugLevel.INFO,
                userId,
                organisationId,
                deviceId: currentDeviceId,
                success: true,
                details: `Device ${deviceId} removed: ${sessionCount} sessions ended, ${refreshTokenCount} refresh tokens revoked`,
            });
        });
