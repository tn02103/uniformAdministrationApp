-- CreateEnum
CREATE TYPE "inspection"."InspectionAttendanceStatus" AS ENUM ('inspected', 'excused', 'missing', 'resigning', 'resigned');

-- CreateEnum
CREATE TYPE "inspection"."InspectionUniformState" AS ENUM ('complete', 'incomplete', 'returned');

-- AlterTable: every existing row is a member that was inspected, which is the default of "status"
ALTER TABLE "inspection"."cadet_inspection"
ADD COLUMN "status" "inspection"."InspectionAttendanceStatus" NOT NULL DEFAULT 'inspected',
ADD COLUMN "uniform_state" "inspection"."InspectionUniformState",
ADD COLUMN "missing_items" INTEGER,
ADD COLUMN "reserve_items" INTEGER,
ADD COLUMN "active_deficiencies" INTEGER,
ADD COLUMN "created_deficiencies" INTEGER,
ADD COLUMN "resolved_deficiencies" INTEGER,
ALTER COLUMN "uniform_complete" DROP NOT NULL,
ALTER COLUMN "inspector" DROP NOT NULL;

-- DataMigration: save the result of all inspections that are closed already, once.
-- Same rules as __unsecuredSaveInspectionResult (src/dal/inspection/_result.ts), for all organisations.
-- "issued_default" and the reserve flags have no history, so today's values are used.
WITH members AS (
            SELECT a."inspectionId", a."cadetId", a."status", i.date::date AS "day", i.fk_assosiation
              FROM (
    SELECT i.id AS "inspectionId",
           c.id AS "cadetId",
           CASE
               WHEN (COALESCE(c.resigned_at, c.deleted_at) AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Berlin')::date <= i.date::date AND CASE WHEN rp.id IS NULL THEN (COALESCE(c.resigned_at, c.deleted_at) AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Berlin')::date ELSE (rp."finishedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Berlin')::date END <= i.date::date THEN 'resigned'
               WHEN (COALESCE(c.resigned_at, c.deleted_at) AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Berlin')::date <= i.date::date THEN 'resigning'
               WHEN ci.id IS NOT NULL THEN 'inspected'
               WHEN dr.fk_inspection IS NOT NULL THEN 'excused'
               ELSE 'missing'
           END AS "status"
      FROM inspection.inspection i
      JOIN base.cadet c ON c.fk_assosiation = i.fk_assosiation
 LEFT JOIN base.resignation_process rp ON rp."cadetId" = c.id AND rp.fk_assosiation = i.fk_assosiation
 LEFT JOIN inspection.cadet_inspection ci ON ci.fk_inspection = i.id AND ci.fk_cadet = c.id AND ci.status = 'inspected'
 LEFT JOIN inspection.deregistration dr ON dr.fk_inspection = i.id AND dr.fk_cadet = c.id
     WHERE i.time_end IS NOT NULL
       AND CASE
               WHEN (COALESCE(c.resigned_at, c.deleted_at) AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Berlin')::date <= i.date::date THEN COALESCE(CASE WHEN rp.id IS NULL THEN (COALESCE(c.resigned_at, c.deleted_at) AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Berlin')::date ELSE (rp."finishedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Berlin')::date END >= i.date::date, true)
               ELSE ci.id IS NOT NULL OR c.date_created <= i.date::date
           END
) a
              JOIN inspection.inspection i ON i.id = a."inspectionId"
        ), types AS (
            SELECT m."inspectionId", m."cadetId", m."day", t.id, t.issued_default, t.using_generation
              FROM members m
              JOIN base.uniform_type t ON t.fk_assosiation = m.fk_assosiation
             WHERE t.recdelete IS NULL OR (t.recdelete AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Berlin')::date > m."day"
        ), issued AS (
            SELECT m."inspectionId", m."cadetId", u.fk_uniform_type,
                   COUNT(*) AS "items",
                   COUNT(*) FILTER (WHERE u."isReserve") AS "reserveByItem",
                   COUNT(*) FILTER (WHERE u."isReserve" OR COALESCE(g."isReserve", false)) AS "reserveWithGeneration"
              FROM members m
              JOIN base.uniform_issued ui ON ui.fk_cadet = m."cadetId"
              JOIN base.uniform u ON u.id = ui.fk_uniform
         LEFT JOIN base.uniform_generation g ON g.id = u.fk_generation
             WHERE (u.recdelete IS NULL OR (u.recdelete AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Berlin')::date > m."day")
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
               resolved_deficiencies = EXCLUDED.resolved_deficiencies;

-- DataMigration: inspected, but the resignation was finished before the day. Does not count in the inspection
UPDATE "inspection"."cadet_inspection" ci
   SET "status" = 'resigned'
  FROM "inspection"."inspection" i
 WHERE i.id = ci.fk_inspection
   AND i.time_end IS NOT NULL
   AND ci.uniform_state IS NULL;

-- DataMigration: members inspected in an inspection that is running right now keep their value until it is closed.
-- The results of closed inspections are calculated above.
UPDATE "inspection"."cadet_inspection" ci
   SET "uniform_state" = CASE WHEN ci.uniform_complete THEN 'complete' ELSE 'incomplete' END::"inspection"."InspectionUniformState"
  FROM "inspection"."inspection" i
 WHERE i.id = ci.fk_inspection
   AND i.time_end IS NULL
   AND ci.uniform_complete IS NOT NULL;

-- UpdateView: use the calculated state, and only inspections in which the member really was inspected.
-- A row does not mean that any more, so the inspector decides. The status is 'resigning' for members
-- inspected during a resignation, also if it was cancelled later.
CREATE OR REPLACE VIEW "base"."v_cadet_generaloverview" AS
SELECT c.id,
    c.fk_assosiation,
    c.firstname,
    c.lastname,
    ci.fk_inspection,
    ci.uniform_state = 'complete' AS "uniformComplete",
    i.date AS "lastInspection",
    count(vdbc.id) AS "activeDeficiencyCount"
   FROM base.cadet c
     LEFT JOIN inspection.cadet_inspection ci ON c.id = ci.fk_cadet AND ci.fk_inspection = (( SELECT ii.id
           FROM inspection.inspection ii
             JOIN inspection.cadet_inspection ici ON ii.id = ici.fk_inspection
          WHERE ici.fk_cadet = c.id AND ici.inspector IS NOT NULL
          ORDER BY ii.date DESC
         LIMIT 1))
     LEFT JOIN inspection.inspection i ON i.id = ci.fk_inspection
     LEFT JOIN inspection.v_deficiency_by_cadet vdbc ON vdbc.fk_cadet = c.id AND vdbc."dateResolved" IS NULL
  WHERE c.status = 'ACTIVE'
  GROUP BY c.id, ci.fk_inspection, ci.uniform_state, i.date;

-- AlterTable: the state of the uniform is only calculated now. "uniform_complete" was calculated in the browser
-- and saved unchecked. This deletes the values entered so far.
ALTER TABLE "inspection"."cadet_inspection" DROP COLUMN "uniform_complete";
