import { Prisma } from "@/prisma/client";
import { getInspectionAttendance } from "./_attendance";
import { calculateUniformResults } from "./_uniformState";

/**
 * The saved results of closed inspections (#869): one row per member that counted in the inspection.
 * Later changes of the settings, items or members do not change them.
 */
export const savedResultWhere = (fk_assosiation: string) => ({
    inspection: { fk_assosiation, timeEnd: { not: null } },
    uniformState: { not: null },
}) satisfies Prisma.CadetInspectionWhereInput;

/**
 * Deficiencies per member at the end of the inspection day (YYYY-MM-DD).
 * SQL on purpose: the view `v_deficiency_by_cadet` decides which member a uniform deficiency belongs to, and is not part of
 * the Prisma schema. Without it, all deficiencies of the organisation would have to be loaded to count them.
 */
export const countDeficienciesByCadet = async (
    fk_assosiation: string,
    inspection: { id: string, date: string },
    client: Prisma.TransactionClient,
) => {
    const list = await client.$queryRaw<{ cadetId: string, active: number, created: number, resolved: number, closed: number }[]>`
        SELECT d.fk_cadet AS "cadetId",
               COUNT(*) FILTER (WHERE d."dateCreated" <= ${inspection.date}::date
                                  AND (d."dateResolved" IS NULL OR d."dateResolved" > ${inspection.date}::date))::int AS "active",
               COUNT(*) FILTER (WHERE d."fk_inspectionCreated" = ${inspection.id})::int AS "created",
               COUNT(*) FILTER (WHERE d."fk_inspectionResolved" = ${inspection.id})::int AS "resolved",
               COUNT(*) FILTER (WHERE d."dateCreated" <= ${inspection.date}::date
                                  AND d."dateResolved" <= ${inspection.date}::date)::int AS "closed"
          FROM inspection.v_deficiency_by_cadet d
          JOIN base.cadet c ON c.id = d.fk_cadet
         WHERE c.fk_assosiation = ${fk_assosiation}
      GROUP BY d.fk_cadet`;
    return new Map(list.map(({ cadetId, ...counts }) => [cadetId, counts]));
};

// Saves the result of every member who counts in the inspection, as of the end of the inspection day.
// Has to run in the transaction that closes the inspection. The rows of inspected members are completed, the others added.
// The migration that added the columns has the same rules in SQL, for the inspections closed before it.
export const __unsecuredSaveInspectionResult = async (
    fk_assosiation: string,
    inspectionId: string,
    client: Prisma.TransactionClient,
) => {
    const inspection = await client.inspection.findFirstOrThrow({
        where: { id: inspectionId, fk_assosiation },
        select: { id: true, date: true },
    });
    const members = await getInspectionAttendance(fk_assosiation, inspection, client);
    const uniforms = await calculateUniformResults(fk_assosiation, members.map(m => m.cadetId), inspection.date, client);
    const deficiencies = await countDeficienciesByCadet(fk_assosiation, inspection, client);

    const where = { fk_inspection: inspectionId, inspection: { fk_assosiation } };
    const inspectedRows = await client.cadetInspection.findMany({
        where: { ...where, inspector: { not: null } },
        select: { id: true, fk_cadet: true, inspector: true },
    });
    const inspectedByCadet = new Map(inspectedRows.map(row => [row.fk_cadet, row]));
    const memberIds = new Set(members.map(m => m.cadetId));

    // replaces all rows at once instead of hundreds of single updates
    await client.cadetInspection.deleteMany({ where });
    await client.cadetInspection.createMany({
        data: [
            ...members.map(({ cadetId, status }) => ({
                id: inspectedByCadet.get(cadetId)?.id,
                fk_inspection: inspectionId,
                fk_cadet: cadetId,
                inspector: inspectedByCadet.get(cadetId)?.inspector,
                status,
                ...uniforms.get(cadetId),
                activeDeficiencies: deficiencies.get(cadetId)?.active ?? 0,
                createdDeficiencies: deficiencies.get(cadetId)?.created ?? 0,
                resolvedDeficiencies: deficiencies.get(cadetId)?.resolved ?? 0,
            })),
            // Inspected, but the resignation was finished before the day: does not count in the inspection, so there is no result.
            // The row is kept for reopening, but must not look like an inspected member.
            ...inspectedRows.filter(row => !memberIds.has(row.fk_cadet))
                .map(row => ({ ...row, fk_inspection: inspectionId, status: 'resigned' as const })),
        ],
    });
};

// Back to the state of a running inspection: only inspected members have a row, without the numbers of the deficiencies.
// An inspected member who resigned has another status after closing, so the inspector tells who was inspected.
export const __unsecuredResetInspectionResult = async (
    fk_assosiation: string,
    inspectionId: string,
    client: Prisma.TransactionClient,
) => {
    const where = { fk_inspection: inspectionId, inspection: { fk_assosiation } };
    await client.cadetInspection.deleteMany({ where: { ...where, inspector: null } });
    await client.cadetInspection.updateMany({
        where,
        data: { status: 'inspected', activeDeficiencies: null, createdDeficiencies: null, resolvedDeficiencies: null },
    });
};
