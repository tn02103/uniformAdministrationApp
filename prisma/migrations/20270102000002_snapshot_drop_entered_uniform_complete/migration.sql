-- The state of the uniform is only calculated now. "uniform_complete" was calculated in the browser and saved unchecked.

-- DataMigration: members inspected in an inspection that is running right now keep their value until it is closed.
-- The results of closed inspections were calculated by the migration before.
UPDATE "inspection"."cadet_inspection" ci
   SET "uniform_state" = CASE WHEN ci.uniform_complete THEN 'complete' ELSE 'incomplete' END::"inspection"."InspectionUniformState"
  FROM "inspection"."inspection" i
 WHERE i.id = ci.fk_inspection
   AND i.time_end IS NULL
   AND ci.uniform_complete IS NOT NULL;

-- UpdateView: use the calculated state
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

-- AlterTable: deletes the values entered so far
ALTER TABLE "inspection"."cadet_inspection" DROP COLUMN "uniform_complete";
