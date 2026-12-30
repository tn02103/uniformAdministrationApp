"use client"

import { useStepUp } from "@/components/authentication/StepUpProvider";
import { useModal } from "@/components/modals/modalProvider";
import { adminRemoveMfaApp } from "@/dal/auth";
import { useUserMfaApps } from "@/dataFetcher/user";
import dayjs from "@/lib/dayjs";
import { useScopedI18n } from "@/lib/locales/client";
import { isStepUpCancelled } from "@/lib/stepUpCancelled";
import { faTrash } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useState } from "react";
import { Badge, Button, ListGroup, Spinner } from "react-bootstrap";
import { toast } from "react-toastify";

type Props = {
    userId: string;
}

/**
 * Shows an admin the MFA configuration of another user: effective state (user setting or organisation rule),
 * default method and all TOTP apps.
 *
 * The only action is removing an app (lost or stolen device). It needs a confirmation, because it also logs the
 * user out on all devices and notifies them by email, and a step-up of the admin (#824). Must not be rendered for the admin's own user.
 *
 * @param userId - The user whose configuration is shown.
 */
export const UserOffcanvasMfaSection = ({ userId }: Props) => {
    const t = useScopedI18n("admin.user.mfa");
    const modal = useModal();
    const withStepUp = useStepUp();
    const { mfa, error, mutate } = useUserMfaApps(userId);
    const [removingAppId, setRemovingAppId] = useState<string | null>(null);

    const defaultApp = mfa?.apps.find(app => app.id === mfa.default2FAMethod);

    const handleRemoveApp = async (appId: string) => {
        setRemovingAppId(appId);
        try {
            await withStepUp(() => adminRemoveMfaApp({ userId, appId }));
            toast.success(t("success.appRemoved"));
        } catch (error) {
            if (isStepUpCancelled(error)) {
                setRemovingAppId(null);
                return;
            }
            toast.error(t("error.removeApp"));
        }
        // Also after an error: the app may be gone already (removed by the user or another admin)
        await mutate().catch(() => undefined);
        setRemovingAppId(null);
    };

    return (
        <section className="mt-4" aria-labelledby="userMfaHeader" data-testid="section_userMfa">
            <div className="d-flex align-items-center gap-2">
                <h3 className="h5 mb-0" id="userMfaHeader">{t("title")}</h3>
                {mfa && (
                    <Badge bg={mfa.mfaActive ? "success" : "secondary"} data-testid="badge_mfaState">
                        {mfa.mfaActive ? t("active") : t("inactive")}
                    </Badge>
                )}
            </div>
            <hr className="mt-1" />

            {!mfa && (error
                ? <p className="text-danger" role="alert">{t("error.load")}</p>
                : <Spinner size="sm" role="status" />
            )}

            {mfa && (
                <>
                    <p className="mb-2">
                        <span className="fw-bold">{t("defaultMethod")}: </span>
                        <span data-testid="txt_defaultMfaMethod">{defaultApp?.appName ?? t("email")}</span>
                    </p>
                    <h4 className="h6 fw-bold">{t("apps")}</h4>
                    {mfa.apps.length === 0 ? (
                        <p className="text-muted">{t("noApps")}</p>
                    ) : (
                        <ListGroup as="ul">
                            {mfa.apps.map(app => (
                                <ListGroup.Item
                                    as="li"
                                    key={app.id}
                                    className="d-flex justify-content-between align-items-center"
                                    data-testid={`div_mfaApp_${app.id}`}
                                >
                                    <div>
                                        <span className="fw-semibold me-2">{app.appName}</span>
                                        <Badge bg={app.verifiedAt ? "success" : "warning"}>
                                            {app.verifiedAt ? t("verified") : t("unverified")}
                                        </Badge>
                                        <small className="d-block text-muted">
                                            {app.lastUsedAt
                                                ? t("lastUsed", { date: dayjs(app.lastUsedAt).format("DD.MM.YYYY HH:mm") })
                                                : t("neverUsed")}
                                        </small>
                                    </div>
                                    <Button
                                        type="button"
                                        variant="outline-danger"
                                        size="sm"
                                        className="border-0"
                                        disabled={removingAppId !== null}
                                        aria-label={t("removeApp", { app: app.appName })}
                                        onClick={() => modal.simpleWarningModal({
                                            header: t("removeAppConfirm.header"),
                                            message: t("removeAppConfirm.message", { app: app.appName }),
                                            primaryOption: t("removeAppConfirm.header"),
                                            primaryFunction: () => handleRemoveApp(app.id),
                                        })}
                                    >
                                        <FontAwesomeIcon icon={faTrash} />
                                    </Button>
                                </ListGroup.Item>
                            ))}
                        </ListGroup>
                    )}
                </>
            )}
        </section>
    );
};
