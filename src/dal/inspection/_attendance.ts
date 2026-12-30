import { Prisma } from "@/prisma/client";

/** One row of `inspectionAttendanceQuery` */
export type InspectionAttendanceStatus = 'inspected' | 'excused' | 'resigned' | 'missing';

/** Calendar day in Germany of a timestamp column. Prisma stores timestamps in UTC, `inspection.date` is the local day. */
export const localDay = (column: string) =>
    Prisma.raw(`(${column} AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Berlin')::date`);

// deleted_at is only the fallback for members deleted without a resignation
const resignationDay = localDay('COALESCE(c.resigned_at, c.deleted_at)');

/**
 * The one rule for who counts in an inspection, and how (#739). Every attendance list and number has to use it.
 * Returns one row per member and inspection: `inspectionId`, `cadetId`, `status`, `uniformComplete`.
 *
 * | Resignation started        | inspected | excused     | neither     |
 * |----------------------------|-----------|-------------|-------------|
 * | before the inspection day  | inspected | not counted | not counted |
 * | on the inspection day      | inspected | excused     | resigned    |
 * | after that day, or never   | inspected | excused     | missing     |
 *
 * Uses the dates and not `cadet.status`, so later changes of the member do not change past inspections.
 */
export const inspectionAttendanceQuery = (
    organisationId: string,
    filter: { inspectionId?: string, cadetId?: string } = {},
) => Prisma.sql`
    SELECT i.id AS "inspectionId",
           c.id AS "cadetId",
           CASE
               WHEN ci.id IS NOT NULL THEN 'inspected'
               WHEN dr.fk_inspection IS NOT NULL THEN 'excused'
               WHEN ${resignationDay} = i.date::date THEN 'resigned'
               ELSE 'missing'
           END AS "status",
           ci.uniform_complete AS "uniformComplete"
      FROM inspection.inspection i
      JOIN base.cadet c ON c.fk_assosiation = i.fk_assosiation
 LEFT JOIN inspection.cadet_inspection ci ON ci.fk_inspection = i.id AND ci.fk_cadet = c.id
 LEFT JOIN inspection.deregistration dr ON dr.fk_inspection = i.id AND dr.fk_cadet = c.id
     WHERE i.fk_assosiation = ${organisationId}
       ${filter.inspectionId ? Prisma.sql`AND i.id = ${filter.inspectionId}` : Prisma.empty}
       ${filter.cadetId ? Prisma.sql`AND c.id = ${filter.cadetId}` : Prisma.empty}
       AND (ci.id IS NOT NULL
        OR (c.date_created <= i.date::date
            AND (${resignationDay} IS NULL OR ${resignationDay} >= i.date::date)))`;
