import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import dayjs from "@/lib/dayjs";
import { prisma } from "@/lib/db";
import { AnonymizationMode, CadetStatus, Prisma } from "@/prisma/client";
import { __unsecuredAnonymizeCadet } from "../../anonymization/anonymize";
import { createResignationProcessSchema, CreateResignationProcessInput } from "@/zod/resignationProcess";

/**
 * Returns selected uniform items and materials for a cadet.
 * Used as part of the member resignation workflow within an existing transaction.
 */
export const __unsecuredProcessCadetEquipmentReturn = async (
    client: Prisma.TransactionClient,
    cadetId: string,
    assosiation: string,
    selectedUniformIds: string[],
    selectedMaterialIds: string[],
) => {
    const now = new Date();

    // Return selected uniform items
    if (selectedUniformIds.length > 0) {
        await client.uniformIssued.updateMany({
            where: {
                uniform: {
                    is: {
                        id: { in: selectedUniformIds },
                        type: { fk_assosiation: assosiation },
                        recdelete: null,
                    },
                },
                fk_cadet: cadetId,
                dateReturned: null,
            },
            data: { dateReturned: now },
        });
    }

    // Return selected materials (by material type ID)
    if (selectedMaterialIds.length > 0) {
        await client.materialIssued.updateMany({
            where: {
                material: {
                    is: {
                        id: { in: selectedMaterialIds },
                        materialGroup: { fk_assosiation: assosiation },
                    },
                },
                fk_cadet: cadetId,
                dateReturned: null,
            },
            data: { dateReturned: now },
        });
    }
};

/**
 * Resolves all open deficiencies of a cadet. Has to run whenever a resignation is finished.
 * During an inspection they count as resolved in it (#739).
 * While a process is only running, deficiencies stay open, so that cancelling it does not lose them.
 */
export const __unsecuredResolveCadetDeficiencies = async (
    client: Prisma.TransactionClient,
    cadetId: string,
    assosiation: string,
    username: string,
) => {
    const activeInspection = await client.inspection.findFirst({
        where: {
            fk_assosiation: assosiation,
            date: dayjs().format("YYYY-MM-DD"),
            timeStart: { not: null },
            timeEnd: null,
        },
        select: { id: true },
    });
    await client.deficiency.updateMany({
        where: {
            fk_cadet: cadetId,
            dateResolved: null,
            type: { fk_assosiation: assosiation },
        },
        data: {
            dateResolved: new Date(),
            userResolved: username,
            fk_inspection_resolved: activeInspection?.id,
        },
    });
};

/**
 * Creates a new resignation process for a cadet. The checklist items of the template are copied
 * (label and sortOrder), so later changes to the template do not affect this process.
 * Soft-deleted templates are rejected by the organisation validation.
 * Also returns selected uniform items/materials. Open deficiencies are only resolved when created as finished.
 * Sets the cadet status to RESIGNING or RESIGNED depending on the finished flag (finished also sets finishedAt).
 * A finished process anonymizes the cadet right away when the organisation's anonymizationMode is IMMEDIATELY.
 * @param data cadetId, resignationProcessTemplateId, and optional fields
 * @throws {Error} When the resignation process is not enabled for the organisation.
 * @throws {Error} When the cadet is not ACTIVE.
 * @returns the created ResignationProcess
 */
export const create = (data: CreateResignationProcessInput) =>
    genericSAValidator(
        AuthRole.inspector,
        data,
        createResignationProcessSchema,
        {
            cadetId: data.cadetId,
            resignationProcessTemplateId: data.resignationProcessTemplateId,
        }
    ).then(([{ assosiation, username }, { cadetId, resignationProcessTemplateId, inspectorComment, preCheckedItemIds, finished, selectedUniformIds, selectedMaterialIds }]) =>
        prisma.$transaction(async (client) => {
            const now = new Date();
            const config = await client.assosiationConfiguration.findUniqueOrThrow({
                where: { assosiationId: assosiation },
                select: { resignationProcessEnabled: true, anonymizationMode: true },
            });
            if (!config.resignationProcessEnabled) {
                throw new Error("Resignation process is not enabled for the organisation");
            }

            const cadet = await client.cadet.findUniqueOrThrow({
                where: { id: cadetId, fk_assosiation: assosiation, deletedAt: null },
            });

            if (cadet.status !== CadetStatus.ACTIVE) {
                throw new Error("Cadet is not ACTIVE");
            }

            const checklistItems = await client.resignationChecklistItemTemplate.findMany({
                where: { processTemplateId: resignationProcessTemplateId, fk_assosiation: assosiation },
            });

            const validPreCheckedItemIds = (preCheckedItemIds ?? []).filter((id) =>
                checklistItems.some((item) => item.id === id)
            );

            const isFinished = finished ?? false;

            await __unsecuredProcessCadetEquipmentReturn(
                client,
                cadetId,
                assosiation,
                selectedUniformIds ?? [],
                selectedMaterialIds ?? [],
            );
            if (isFinished) {
                await __unsecuredResolveCadetDeficiencies(client, cadetId, assosiation, username);
            }

            const resignationProcess = await client.resignationProcess.create({
                data: {
                    cadetId,
                    templateId: resignationProcessTemplateId,
                    fk_assosiation: assosiation,
                    inspectorComment: inspectorComment ?? null,
                    finishedAt: isFinished ? now : null,
                    checklistItems: {
                        createMany: {
                            data: checklistItems.map((item) => {
                                const isPreChecked = validPreCheckedItemIds.includes(item.id);
                                return {
                                    checklistTemplateId: item.id,
                                    label: item.label,
                                    sortOrder: item.sortOrder,
                                    completedAt: isPreChecked ? new Date() : null,
                                    completedByUser: isPreChecked ? username : null,
                                };
                            }),
                        },
                    },
                },
            });

            await client.cadet.update({
                where: { id: cadetId, fk_assosiation: assosiation, deletedAt: null },
                data: {
                    status: isFinished ? CadetStatus.RESIGNED : CadetStatus.RESIGNING,
                    resignedAt: now,
                },
            });

            if (isFinished && config.anonymizationMode === AnonymizationMode.IMMEDIATELY) {
                await __unsecuredAnonymizeCadet(cadetId, assosiation, client);
                // reload so the cleared inspectorComment is not returned to the caller
                return client.resignationProcess.findUniqueOrThrow({
                    where: { id: resignationProcess.id, fk_assosiation: assosiation },
                });
            }

            return resignationProcess;
        })
    );
