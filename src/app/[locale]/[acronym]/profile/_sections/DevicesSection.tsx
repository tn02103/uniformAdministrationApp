"use client";

import { useModal } from "@/components/modals/modalProvider";
import { removeDevice, renameDevice, userLogoutOtherDevices } from "@/dal/auth";
import { toast } from "react-toastify";
import { useScopedI18n } from "@/lib/locales/client";
import type { OwnProfileData } from "@/dataFetcher/profile";
import { InlineEditInputFormField } from "@/components/fields/InlineEditInputFormField";
import { deviceNameSchema } from "@/zod/auth";
import type { KeyedMutator } from "swr";
import { LabelIconButton } from "@/components/Buttons/LabelIconButton";

type Device = OwnProfileData["devices"][number];

type Props = {
    devices: Device[];
    mutate: KeyedMutator<OwnProfileData | null>;
};

/**
 * Displays all devices of the user, the current one marked with a badge.
 *
 * Devices can be renamed inline and removed after a confirmation, which logs them
 * out. The current device has no remove button (the logout is used for it), and
 * removed devices stay in the list as inactive without any action.
 *
 * "Log out from all other devices" asks for confirmation, then ends all sessions
 * of the user except the current one.
 *
 * @param devices - Device records to display.
 * @param mutate - SWR mutate function to refresh the profile data after a change.
 */
export const DevicesSection = ({ devices, mutate }: Props) => {
    const t = useScopedI18n("profile.devices");
    const modal = useModal();

    const handleRename = async (device: Device, name: string) => {
        try {
            await renameDevice({ deviceId: device.id, name });
        } catch (error) {
            console.error("Renaming the device failed:", error);
            toast.error(t("renameFailed"));
        }
        await mutate();
    };

    const handleRemove = (device: Device) => modal.simpleWarningModal({
        header: t("removeConfirm.header"),
        message: t("removeConfirm.message", { name: device.name }),
        primaryOption: t("remove"),
        primaryFunction: async () => {
            try {
                await removeDevice({ deviceId: device.id });
                toast.success(t("removeSuccess"));
            } catch (error) {
                console.error("Removing the device failed:", error);
                toast.error(t("removeFailed"));
            }
            await mutate();
        },
    });

    const handleLogoutOthers = () => modal.simpleWarningModal({
        header: t("logoutOthersConfirm.header"),
        message: t("logoutOthersConfirm.message"),
        primaryOption: t("logoutOthers"),
        primaryFunction: async () => {
            try {
                await userLogoutOtherDevices();
                toast.success(t("logoutOthersSuccess"));
            } catch (error) {
                console.error("Logout from all other devices failed:", error);
                toast.error(t("logoutOthersFailed"));
            }
        },
    });

    return (
        <div className="card mb-4" data-testid="section-devices">
            <div className="card-header d-flex justify-content-between align-items-center">
                <h2 className="h5 mb-0">{t("title")}</h2>
                <button
                    type="button"
                    className="btn btn-outline-danger btn-sm"
                    data-testid="btn_logoutOthers"
                    onClick={handleLogoutOthers}
                >
                    {t("logoutOthers")}
                </button>
            </div>
            <div className="card-body">
                {devices.length === 0 ? (
                    <p className="text-muted mb-0">{t("noDevices")}</p>
                ) : (
                    <ul className="list-group list-group-flush">
                        {devices.map((device) => (
                            <li key={device.id} className="list-group-item" data-testid={`device_${device.id}`}>
                                <div className="d-flex flex-wrap flex-sm-nowrap justify-content-between align-items-center gap-2">
                                    <div>
                                        <div className="d-flex align-items-center gap-2">
                                            {device.valid ? (
                                                <InlineEditInputFormField
                                                    name="name"
                                                    value={device.name}
                                                    ariaLabel={t("name")}
                                                    textClassName="fw-semibold"
                                                    zodSchema={deviceNameSchema}
                                                    onSave={(name) => handleRename(device, name)}
                                                />
                                            ) : (
                                                <span className="fw-semibold">{device.name}</span>
                                            )}
                                            {device.isCurrent && (
                                                <span className="badge bg-success">{t("currentDevice")}</span>
                                            )}
                                            {!device.valid && (
                                                <span className="badge bg-secondary">{t("inactive")}</span>
                                            )}
                                        </div>
                                        <div className="text-muted small d-flex flex-column flex-sm-row flex-sm-wrap column-gap-3">
                                            <span>{t("addedOn")}: {new Date(device.createdAt).toLocaleDateString()}</span>
                                            <span>{t("lastUsed")}: {new Date(device.lastUsedAt).toLocaleDateString()}</span>
                                            <span>{t("ipAddress")}: {device.lastIpAddress}</span>
                                        </div>
                                    </div>
                                    {device.valid && !device.isCurrent && (
                                        <LabelIconButton
                                            variantKey="delete"
                                            size="sm"
                                            className="border-0 flex-shrink-0"
                                            onClick={() => handleRemove(device)}
                                        />
                                    )}
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </div>
    );
};
