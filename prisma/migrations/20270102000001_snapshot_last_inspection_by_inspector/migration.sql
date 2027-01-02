-- UpdateView: the last inspection is the last one in which the member really was inspected, so the inspector decides.
-- The status is 'resigning' for members inspected during a resignation, also if it was cancelled later.
CREATE OR REPLACE VIEW "base"."v_cadet_generaloverview" AS
SELECT c.id,
    c.fk_assosiation,
    c.firstname,
    c.lastname,
    ci.fk_inspection,
    ci.uniform_complete AS "uniformComplete",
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
  GROUP BY c.id, ci.fk_inspection, ci.uniform_complete, i.date;
