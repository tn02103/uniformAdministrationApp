import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { CadetStatus } from "@/prisma/client";
import { cancelResignationProcessSchema, CancelResignationProcessInput } from "@/zod/resignationProcess";

/**
 * Cancels a running resignation process. The process and its checklist items are deleted and the
 * cadet is ACTIVE again, so a new process can be started later.
 * Uniform items and materials that were already returned stay returned.
 * @param data resignationProcessId
 * @throws {Error} When the resignation process is already finished.
 * @throws {Error} When the cadet is not RESIGNING.
 */
export const cancel = (data: CancelResignationProcessInput) =>
    genericSAValidator(
        AuthRole.materialManager,
        data,
        cancelResignationProcessSchema,
        { resignationProcessId: data.resignationProcessId }
    ).then(([{ assosiation }, { resignationProcessId }]) =>
        prisma.$transaction(async (client) => {
            const process = await client.resignationProcess.findUniqueOrThrow({
                where: { id: resignationProcessId, fk_assosiation: assosiation },
                select: { cadetId: true },
            });

            await client.resignationChecklistItem.deleteMany({
                where: { processId: resignationProcessId, process: { fk_assosiation: assosiation } },
            });

            // the conditions on finishedAt and status guard against finishing the process concurrently
            const deleted = await client.resignationProcess.deleteMany({
                where: { id: resignationProcessId, fk_assosiation: assosiation, finishedAt: null },
            });
            if (deleted.count !== 1) {
                throw new Error("Resignation process is already finished");
            }

            const updated = await client.cadet.updateMany({
                where: { id: process.cadetId, fk_assosiation: assosiation, status: CadetStatus.RESIGNING },
                data: { status: CadetStatus.ACTIVE, resignedAt: null },
            });
            if (updated.count !== 1) {
                throw new Error("Cadet is not RESIGNING");
            }
        })
    );
