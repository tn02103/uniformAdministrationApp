import { Prisma } from "@/prisma/client";

/** One row of `inspectionAttendanceQuery` */
export type InspectionAttendanceStatus = 'inspected' | 'excused' | 'resigning' | 'resigned' | 'missing';

/** Calendar day in Germany of a timestamp column. Prisma stores timestamps in UTC, `inspection.date` is the local day. */
export const localDay = (column: string) =>
    Prisma.raw(`(${column} AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Berlin')::date`);

// deleted_at is only the fallback for members deleted without a resignation
const resignationDay = localDay('COALESCE(c.resigned_at, c.deleted_at)');
// NULL while the process is running. Without a process the resignation is finished on the day it started
const resignationEndDay = Prisma.sql`CASE WHEN rp.id IS NULL THEN ${resignationDay} ELSE ${localDay('rp."finishedAt"')} END`;

/**
 * The one rule for who counts in an inspection, and how (#739). Every attendance list and number has to use it.
 * Returns one row per member and inspection: `inspectionId`, `cadetId`, `status`, `uniformComplete`.
 *
 * | Resignation                               | inspected  | excused    | neither    |
 * |-------------------------------------------|------------|------------|------------|
 * | finished before the inspection day        | not listed | not listed | not listed |
 * | finished on it                            | resigned   | resigned   | resigned   |
 * | started before or on it, and still open   | resigning  | resigning  | resigning  |
 * | started after it, or never                | inspected  | excused    | missing    |
 *
 * A resignation always wins: `resigning` and `resigned` members are listed, but never count as active, inspected or excused.
 * Both are the state at the end of the inspection day: a process finished later stays `resigning` in that inspection.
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
               WHEN ${resignationDay} <= i.date::date AND ${resignationEndDay} <= i.date::date THEN 'resigned'
               WHEN ${resignationDay} <= i.date::date THEN 'resigning'
               WHEN ci.id IS NOT NULL THEN 'inspected'
               WHEN dr.fk_inspection IS NOT NULL THEN 'excused'
               ELSE 'missing'
           END AS "status",
           CASE WHEN ${resignationDay} <= i.date::date THEN NULL ELSE ci.uniform_complete END AS "uniformComplete"
      FROM inspection.inspection i
      JOIN base.cadet c ON c.fk_assosiation = i.fk_assosiation
 LEFT JOIN base.resignation_process rp ON rp."cadetId" = c.id AND rp.fk_assosiation = i.fk_assosiation
 LEFT JOIN inspection.cadet_inspection ci ON ci.fk_inspection = i.id AND ci.fk_cadet = c.id
 LEFT JOIN inspection.deregistration dr ON dr.fk_inspection = i.id AND dr.fk_cadet = c.id
     WHERE i.fk_assosiation = ${organisationId}
       ${filter.inspectionId ? Prisma.sql`AND i.id = ${filter.inspectionId}` : Prisma.empty}
       ${filter.cadetId ? Prisma.sql`AND c.id = ${filter.cadetId}` : Prisma.empty}
       AND CASE
               WHEN ${resignationDay} <= i.date::date THEN COALESCE(${resignationEndDay} >= i.date::date, true)
               ELSE ci.id IS NOT NULL OR c.date_created <= i.date::date
           END`;
