import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { AnonymizationMode, CadetStatus } from "@/prisma/client";
import { __unsecuredAnonymizeCadet } from "../../anonymization/anonymize";
import { completeChecklistItemSchema, CompleteChecklistItemInput, completeChecklistSchema, CompleteChecklistInput } from "@/zod/resignationProcess";
import { __unsecuredResolveCadetDeficiencies } from "./create";

/**
 * Marks a single checklist item as completed or uncompleted within a resignation process.
 * @param data resignationProcessId, checklistItemId (id of the process's checklist item), completed flag
 * @throws {Error} When the resignation process is already finished.
 * @throws {Error} When the checklist item is not part of the process.
 */
export const completeChecklistItem = (data: CompleteChecklistItemInput) =>
    genericSAValidator(
        AuthRole.materialManager,
        data,
        completeChecklistItemSchema,
        { resignationProcessId: data.resignationProcessId }
    ).then(([{ username, assosiation }, { resignationProcessId, checklistItemId, completed }]) =>
        prisma.$transaction(async (client) => {
            const process = await client.resignationProcess.findUniqueOrThrow({
                where: { id: resignationProcessId, fk_assosiation: assosiation },
                select: { finishedAt: true },
            });
            if (process.finishedAt) {
                throw new Error("Resignation process is already finished");
            }

            const updateResult = await client.resignationChecklistItem.updateMany({
                where: {
                    id: checklistItemId,
                    processId: resignationProcessId,
                    process: { fk_assosiation: assosiation },
                },
                data: {
                    completedAt: completed ? new Date() : null,
                    completedByUser: completed ? username : null,
                },
            });

            if (updateResult.count === 0) {
                throw new Error("Checklist item status not found");
            }

            await client.resignationProcess.update({
                where: { id: resignationProcessId, fk_assosiation: assosiation },
                data: { updatedAt: new Date() },
            });
        })
    );

/**
 * Finishes the resignation process without changing checklist item completion state.
 * Sets finishedAt and the cadet status to RESIGNED. cadet.resignedAt keeps the start date of the process.
 * Resolves all open deficiencies of the cadet.
 * Anonymizes the cadet right away when the organisation's anonymizationMode is IMMEDIATELY.
 * @param data resignationProcessId
 * @throws {Error} When the resignation process is already finished.
 * @throws {Error} When the cadet is not RESIGNING.
 */
export const completeProcess = (data: CompleteChecklistInput) =>
    genericSAValidator(
        AuthRole.materialManager,
        data,
        completeChecklistSchema,
        { resignationProcessId: data.resignationProcessId }
    ).then(([{ assosiation, username }, { resignationProcessId }]) =>
        prisma.$transaction(async (client) => {
            const now = new Date();
            const process = await client.resignationProcess.findUniqueOrThrow({
                where: { id: resignationProcessId, fk_assosiation: assosiation },
                select: { finishedAt: true, cadetId: true, cadet: { select: { status: true } } },
            });
            if (process.finishedAt) {
                throw new Error("Resignation process is already finished");
            }
            if (process.cadet.status !== CadetStatus.RESIGNING) {
                throw new Error("Cadet is not RESIGNING");
            }

            await client.resignationProcess.update({
                where: { id: resignationProcessId, fk_assosiation: assosiation },
                data: {
                    finishedAt: now,
                    updatedAt: now,
                    cadet: {
                        update: {
                            status: CadetStatus.RESIGNED,
                        }
                    }
                },
            });

            await __unsecuredResolveCadetDeficiencies(client, process.cadetId, assosiation, username);

            const config = await client.assosiationConfiguration.findUniqueOrThrow({
                where: { assosiationId: assosiation },
                select: { anonymizationMode: true },
            });
            if (config.anonymizationMode === AnonymizationMode.IMMEDIATELY) {
                await __unsecuredAnonymizeCadet(process.cadetId, assosiation, client);
            }
        })
    );
