import { returnMaterial } from "@/actions/controllers/CadetMaterialController";
import { ActionButton } from "@/components/Buttons/ActionButton";
import { useModal } from "@/components/modals/modalProvider";
import { cancelResignationProcess, completeResignationChecklistItem, completeResignationProcess } from "@/dal/cadet/resignation/process";
import { returnUniformItem } from "@/dal/uniform/item/_index";
import dayjs from "@/lib/dayjs";
import { useScopedI18n } from "@/lib/locales/client";
import { CadetWithNonNullResignationProcess } from "@/types/resignationProcessTypes";
import { faCircleCheck, faCircleXmark } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { Button, Offcanvas } from "react-bootstrap";
import { toast } from "react-toastify";


export default function ResignationProcessOffcanvas({
    member,
    onClose,
    editable = true,
}: {
    member: CadetWithNonNullResignationProcess;
    onClose: () => void;
    editable?: boolean;
}) {
    const t = useScopedI18n("resignation.managementOverview.offcanvas");
    const tCommon = useScopedI18n("common");

    const router = useRouter();
    const modal = useModal();

    const todoCount = member.resignationProcess.checklistItems.length;
    const completedCount = member.resignationProcess.checklistItems.filter(item => item.completedAt).length;
    const todoStatus = completedCount === todoCount;
    const uniformStatus = member.uniformIssued.length === 0;
    const materialStatus = member.materialIssued.length === 0;
    const allCompleted = todoStatus && uniformStatus && materialStatus;


    const handleTaskToggle = useCallback((itemId: string, completed: boolean) => {
        completeResignationChecklistItem({
            resignationProcessId: member.resignationProcess!.id,
            checklistItemId: itemId,
            completed
        }).then(() => {
            router.refresh();
        }).catch(() => {
            toast.error(t('errors.toggleTask'));
        });
    }, [member.resignationProcess, router, t]);

    const handleWithdrawUniform = useCallback((uniformId: string) => {
        returnUniformItem({ uniformId, cadetId: member.id }).then(() => {
            router.refresh();
        }).catch(() => {
            toast.error(t('errors.withdrawUniform'));
        })
    }, [member.id, router, t]);

    const handleWithdrawMaterial = useCallback((materialId: string) => {
        returnMaterial(member.id, materialId).then(() => {
            router.refresh();
        }).catch(() => {
            toast.error(t('errors.withdrawMaterial'));
        })
    }, [member.id, router, t]);

    const handleCompleteProcess = useCallback(() => {
        completeResignationProcess({ resignationProcessId: member.resignationProcess!.id }).then(() => {
            onClose();
            router.refresh();
        }).catch(() => {
            toast.error(t('errors.completeProcess'));
        });
    }, [member.resignationProcess, router, onClose, t]);

    const handleCancelProcess = useCallback(() => {
        const cadet = member.fullname;
        modal.simpleWarningModal({
            header: t('cancelProcess.header', { cadet }),
            message: (
                <>
                    <p>{t('cancelProcess.message', { cadet })}</p>
                    <ul className="mb-0">
                        <li>{t('cancelProcess.processDeleted')}</li>
                        <li>{t('cancelProcess.returnsKept')}</li>
                        <li>{t('cancelProcess.deficienciesKept')}</li>
                    </ul>
                </>
            ),
            primaryOption: t('cancelProcess.confirm'),
            cancelOption: t('cancelProcess.back'),
            primaryFunction: () => cancelResignationProcess({ resignationProcessId: member.resignationProcess.id }).then(() => {
                toast.success(t('cancelProcess.success', { cadet }));
                onClose();
                router.refresh();
            }).catch(() => {
                toast.error(t('errors.cancelProcess'));
            }),
        });
    }, [member.fullname, member.resignationProcess, modal, router, onClose, t]);

    return (
        <Offcanvas show onHide={onClose} placement="end" style={{ width: "500px" }} backdrop={true}>
            <Offcanvas.Header closeButton>
                <Offcanvas.Title>{t('header', { cadet: member.fullname })}</Offcanvas.Title>
            </Offcanvas.Header>
            <Offcanvas.Body>
                <h2 className="fs-4 text-center">{t('processDetails.header')}</h2>
                <table>
                    <tbody>
                        <tr>
                            <th className="text-end pe-2">{t('processDetails.status')}</th>
                            <td>{member.resignationProcess.finishedAt ? t('processDetails.completed') : t('processDetails.inProgress')}</td>
                        </tr>
                        <tr>
                            <th className="text-end pe-2">{t('processDetails.todos')}</th>
                            <td>
                                <FontAwesomeIcon icon={todoStatus ? faCircleCheck : faCircleXmark} className={todoStatus ? "text-success" : "text-danger"} />
                                {completedCount} / {todoCount}
                            </td>
                        </tr>
                        <tr>
                            <th className="text-end pe-2">{t('processDetails.uniformReturned')}</th>
                            <td>
                                <FontAwesomeIcon icon={uniformStatus ? faCircleCheck : faCircleXmark} className={uniformStatus ? "text-success" : "text-danger"} />
                                {uniformStatus ? tCommon('yes') : tCommon('no')}
                            </td>
                        </tr>
                        <tr>
                            <th className="text-end pe-2">{t('processDetails.materialReturned')}</th>
                            <td>
                                <FontAwesomeIcon icon={materialStatus ? faCircleCheck : faCircleXmark} className={materialStatus ? "text-success" : "text-danger"} />
                                {materialStatus ? tCommon('yes') : tCommon('no')}
                            </td>
                        </tr>
                        <tr>
                            <th className="text-end pe-2">{t('processDetails.template')}</th>
                            <td>{member.resignationProcess.template.name}</td>
                        </tr>
                        <tr>
                            <th className="text-end pe-2" >{t('processDetails.startedAt')}</th>
                            <td>{dayjs(member.resignationProcess.createdAt).format("DD.MM.YYYY HH:mm")}</td>
                        </tr>
                        {member.resignationProcess.finishedAt && (
                            <tr>
                                <th className="text-end pe-2">{t('processDetails.finishedAt')}</th>
                                <td>{dayjs(member.resignationProcess.finishedAt).format("DD.MM.YYYY HH:mm")}</td>
                            </tr>
                        )}
                        <tr>
                            <th className="text-end pe-2">{t('processDetails.lastUpdatedAt')}</th>
                            <td>{dayjs(member.resignationProcess.updatedAt).format("DD.MM.YYYY HH:mm")}</td>
                        </tr>
                        <tr>
                            <th className="text-end pe-2">{t('processDetails.comment')}</th>
                            <td>{member.resignationProcess.inspectorComment || "--"}</td>
                        </tr>
                    </tbody>
                </table>
                {editable && (
                    <div className="d-flex justify-content-center gap-2 mt-3">
                        <Button
                            size="sm"
                            onClick={handleCompleteProcess}
                            variant={allCompleted ? "success" : (!uniformStatus || !materialStatus ? "warning" : "primary")}
                        >
                            {t('completeProcess')}
                        </Button>
                        <Button size="sm" variant="outline-danger" onClick={handleCancelProcess}>
                            {t('cancelProcess.button')}
                        </Button>
                    </div>
                )}
                <h2 className="fs-4 mt-5 text-center">{t('todos.header')}</h2>
                <div>
                    {member.resignationProcess.checklistItems.map(item => (
                        <div className="d-flex align-items-center my-1" key={item.id}>
                            <button
                                className="border-0 bg-transparent"
                                aria-label={item.label}
                                title={item.completedAt ? dayjs(item.completedAt).format("DD.MM.YYYY HH:mm") : ""}
                                disabled={!editable}
                                onClick={() => handleTaskToggle(item.id, !item.completedAt)}
                            >
                                <FontAwesomeIcon
                                    className={(item.completedAt ? "text-success" : "text-danger") + " border-0" + (!editable ? " opacity-75" : "")}
                                    icon={item.completedAt ? faCircleCheck : faCircleXmark}
                                />
                            </button>
                            <span className="text-end pe-2">{item.label}</span>
                        </div>
                    ))}
                </div>
                <h2 className="fs-4 mt-5 text-center">{t('missingReturns.header')}</h2>
                <h3 className="fs-6 fw-bold mt-2">{t('missingReturns.uniform')}</h3>
                <div>
                    {member.uniformIssued.length > 0 ? (
                        <ul className="p-0">
                            {member.uniformIssued.map(({ uniform }) => (
                                <li key={uniform.id} className="d-flex align-items-start m-1 fs-6">
                                    {editable && (
                                        <ActionButton
                                            variantKey="withdraw"
                                            buttonClass="bg-transparent text-danger"
                                            onClick={() => handleWithdrawUniform(uniform.id)}
                                        />
                                    )}
                                    {uniform.type.name}-{uniform.number}
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p>{t('missingReturns.uniformComplete')}</p>
                    )}
                </div>
                <h3 className="fs-6 fw-bold mt-2">{t('missingReturns.material')}</h3>
                <div>
                    {member.materialIssued.length > 0 ? (
                        <ul className="p-0">
                            {member.materialIssued.map(({ material }) => (
                                <li key={material.id} className="d-flex align-items-start m-1 fs-6">
                                    {editable && (
                                        <ActionButton
                                            variantKey="withdraw"
                                            onClick={() => handleWithdrawMaterial(material.id)}
                                            buttonClass="bg-transparent text-danger"
                                        />
                                    )}
                                    {material.materialGroup.description} - {material.typename}
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p>{t('missingReturns.materialComplete')}</p>
                    )}
                </div>
            </Offcanvas.Body>
        </Offcanvas>
    )
}