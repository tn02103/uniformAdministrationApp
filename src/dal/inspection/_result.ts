import { Prisma } from "@/prisma/client";
import { inspectionAttendanceQuery, localDay } from "./_attendance";

/**
 * The saved result of closed inspections (#869): one row per member that counted in the inspection, with `inspectionId`,
 * `cadetId`, `status`, `uniformState` and the numbers. Later changes of the settings, items or members do not change it.
 */
export const savedAttendanceQuery = (
    organisationId: string,
    filter: { inspectionId?: string, cadetId?: string } = {},
) => Prisma.sql`
    SELECT ci.fk_inspection AS "inspectionId",
           ci.fk_cadet AS "cadetId",
           ci.status::text AS "status",
           ci.uniform_state::text AS "uniformState",
           ci.missing_items AS "missingItems",
           ci.reserve_items AS "reserveItems",
           ci.active_deficiencies AS "activeDeficiencies",
           ci.created_deficiencies AS "createdDeficiencies",
           ci.resolved_deficiencies AS "resolvedDeficiencies"
      FROM inspection.cadet_inspection ci
      JOIN inspection.inspection i ON i.id = ci.fk_inspection
     WHERE i.fk_assosiation = ${organisationId}
       AND i.time_end IS NOT NULL
       AND ci.uniform_state IS NOT NULL
       ${filter.inspectionId ? Prisma.sql`AND i.id = ${filter.inspectionId}` : Prisma.empty}
       ${filter.cadetId ? Prisma.sql`AND ci.fk_cadet = ${filter.cadetId}` : Prisma.empty}`;

// Saves the result of every member who counts in the inspection, as of the end of the inspection day.
// Has to run in the transaction that closes the inspection. The rows of inspected members are completed, the others added.
//
// Uniform: a member misses items if any type has fewer issued than `issued_default`, types with 0 never count.
// The generation's reserve flag counts too. Same rules as `getUniformCountByType`.
// The migration that added the columns contains a copy of this query for the inspections closed before it.
export const __unsecuredSaveInspectionResult = async (
    fk_assosiation: string,
    inspectionId: string,
    client: Prisma.TransactionClient,
) => {
    await client.$executeRaw`
        WITH members AS (
            SELECT a."inspectionId", a."cadetId", a."status", i.date::date AS "day", i.fk_assosiation
              FROM (${inspectionAttendanceQuery(fk_assosiation, { inspectionId })}) a
              JOIN inspection.inspection i ON i.id = a."inspectionId"
        ), types AS (
            SELECT m."inspectionId", m."cadetId", m."day", t.id, t.issued_default, t.using_generation
              FROM members m
              JOIN base.uniform_type t ON t.fk_assosiation = m.fk_assosiation
             WHERE t.recdelete IS NULL OR ${localDay('t.recdelete')} > m."day"
        ), issued AS (
            SELECT m."inspectionId", m."cadetId", u.fk_uniform_type,
                   COUNT(*) AS "items",
                   COUNT(*) FILTER (WHERE u."isReserve") AS "reserveByItem",
                   COUNT(*) FILTER (WHERE u."isReserve" OR COALESCE(g."isReserve", false)) AS "reserveWithGeneration"
              FROM members m
              JOIN base.uniform_issued ui ON ui.fk_cadet = m."cadetId"
              JOIN base.uniform u ON u.id = ui.fk_uniform
         LEFT JOIN base.uniform_generation g ON g.id = u.fk_generation
             WHERE (u.recdelete IS NULL OR ${localDay('u.recdelete')} > m."day")
               AND ui.date_issued <= m."day"
               AND (ui.date_returned IS NULL OR ui.date_returned > m."day")
          GROUP BY m."inspectionId", m."cadetId", u.fk_uniform_type
        ), uniforms AS (
            SELECT t."inspectionId", t."cadetId",
                   SUM(GREATEST(t.issued_default - COALESCE(i."items", 0), 0)) AS "missingItems",
                   SUM(COALESCE(CASE WHEN t.using_generation THEN i."reserveWithGeneration" ELSE i."reserveByItem" END, 0)) AS "reserveItems",
                   SUM(COALESCE(i."items", 0)) AS "items"
              FROM types t
         LEFT JOIN issued i ON i."inspectionId" = t."inspectionId" AND i."cadetId" = t."cadetId" AND i.fk_uniform_type = t.id
          GROUP BY t."inspectionId", t."cadetId"
        ), deficiencies AS (
            SELECT m."inspectionId", m."cadetId",
                   COUNT(*) FILTER (WHERE d."dateCreated" <= m."day"
                                      AND (d."dateResolved" IS NULL OR d."dateResolved" > m."day")) AS "active",
                   COUNT(*) FILTER (WHERE d."fk_inspectionCreated" = m."inspectionId") AS "created",
                   COUNT(*) FILTER (WHERE d."fk_inspectionResolved" = m."inspectionId") AS "resolved"
              FROM members m
              JOIN inspection.v_deficiency_by_cadet d ON d.fk_cadet = m."cadetId"
          GROUP BY m."inspectionId", m."cadetId"
        )
        INSERT INTO inspection.cadet_inspection AS ci
               (fk_inspection, fk_cadet, status, uniform_state, missing_items, reserve_items,
                active_deficiencies, created_deficiencies, resolved_deficiencies)
        SELECT m."inspectionId",
               m."cadetId",
               m."status"::inspection."InspectionAttendanceStatus",
               -- without any item now or before, nothing was returned
               (CASE WHEN COALESCE(u."items", 0) = 0
                          AND EXISTS (SELECT 1 FROM base.uniform_issued ui
                                       WHERE ui.fk_cadet = m."cadetId" AND ui.date_issued <= m."day") THEN 'returned'
                     WHEN u."missingItems" > 0 THEN 'incomplete'
                     ELSE 'complete' END)::inspection."InspectionUniformState",
               COALESCE(u."missingItems", 0),
               COALESCE(u."reserveItems", 0),
               COALESCE(d."active", 0),
               COALESCE(d."created", 0),
               COALESCE(d."resolved", 0)
          FROM members m
     LEFT JOIN uniforms u ON u."inspectionId" = m."inspectionId" AND u."cadetId" = m."cadetId"
     LEFT JOIN deficiencies d ON d."inspectionId" = m."inspectionId" AND d."cadetId" = m."cadetId"
   ON CONFLICT (fk_inspection, fk_cadet) DO UPDATE
           SET status = EXCLUDED.status,
               uniform_state = EXCLUDED.uniform_state,
               missing_items = EXCLUDED.missing_items,
               reserve_items = EXCLUDED.reserve_items,
               active_deficiencies = EXCLUDED.active_deficiencies,
               created_deficiencies = EXCLUDED.created_deficiencies,
               resolved_deficiencies = EXCLUDED.resolved_deficiencies`;

    // Inspected, but the resignation was finished before the day: does not count in the inspection, so there is no result.
    // The row is kept for reopening, but must not look like an inspected member.
    await client.cadetInspection.updateMany({
        where: { fk_inspection: inspectionId, inspection: { fk_assosiation }, uniformState: null },
        data: { status: 'resigned' },
    });
};

// Back to the state of a running inspection: only inspected members have a row, without a result.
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
        data: {
            status: 'inspected',
            uniformState: null,
            missingItems: null,
            reserveItems: null,
            activeDeficiencies: null,
            createdDeficiencies: null,
            resolvedDeficiencies: null,
        },
    });
};
