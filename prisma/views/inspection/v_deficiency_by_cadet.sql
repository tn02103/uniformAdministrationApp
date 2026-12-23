SELECT
  d.id,
  dt.id AS "typeId",
  dt.name AS "typeName",
  d.fk_deficiency_type AS "fk_deficiencyType",
  d.description,
  d.comment,
  d.date_created AS "dateCreated",
  d.date_updated AS "dateUpdated",
  d.date_resolved AS "dateResolved",
  d.user_created AS "userCreated",
  d.user_updated AS "userUpdated",
  d.user_resolved AS "userResolved",
  d.fk_inspection_created AS "fk_inspectionCreated",
  d.fk_inspection_resolved AS "fk_inspectionResolved",
  COALESCE(d.fk_cadet, ui.fk_cadet) AS fk_cadet,
  d.fk_uniform,
  d.fk_material
FROM
  (
    (
      inspection.deficiency d
      JOIN inspection.deficiency_type dt ON ((dt.id = d.fk_deficiency_type))
    )
    LEFT JOIN base.uniform_issued ui ON (
      (
        (ui.fk_uniform = d.fk_uniform)
        AND (ui.date_returned IS NULL)
        AND (d.fk_cadet IS NULL)
      )
    )
  );