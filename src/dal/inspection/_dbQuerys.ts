import dayjs from "@/lib/dayjs";
import { InspectionReview, InspectionReviewCadet, InspectionReviewDeficiency } from "@/types/deficiencyTypes";
import { Prisma } from "@/prisma/client";

export class DBQuery {
  getInspectionReviewData = async (fk_assosiation: string, id: string, client: Prisma.TransactionClient) => {
    const insp = await this.getInspectionInformation(id, client).then(d => d[0]);
    const activeDeficiencieList = await this.getActiveDeficiencyList(id, client);
    const cadetList = await this.getInspectionReviewCadetList(fk_assosiation, id, insp.date, insp.time_start ?? '00:00', client);
    return {
      id: id,
      date: insp.date,
      name: insp.name,
      timeStart: insp.time_start,
      timeEnd: insp.time_end,
      deregisteredCadets: Number(insp.deregisteredCadets) ?? 0,
      activeCadets: Number(insp.activeCadets) ?? 0,
      cadetsInspected: Number(insp.cadetsInspected) ?? 0,
      newDeficiencies: Number(insp.newDeficiencies) ?? 0,
      activeDeficiencies: Number(insp.activeDeficiencies) ?? 0,
      resolvedDeficiencies: Number(insp.newlyResolvedDeficiencies) ?? 0,
      cadetList: cadetList,
      activeDeficiencyList: activeDeficiencieList,
    } satisfies InspectionReview
  }

  getInspectionInformation = (id: string, client: Prisma.TransactionClient) =>
    client.$queryRaw<{
      id: string,
      date: string,
      name: string,
      time_start: string,
      time_end: string,
      cadetsInspected: bigint,
      deregisteredCadets: bigint,
      activeCadets: bigint,
      newlyResolvedDeficiencies: bigint,
      newDeficiencies: bigint,
      activeDeficiencies: bigint
    }[]>`
             SELECT i.id,
                    i.name,
        	          i.date,
                    i.time_start,
                    i.time_end,
        	          (SELECT COUNT(ic.id)
                       FROM inspection.cadet_inspection ic
                      WHERE ic.fk_inspection = i.id) as "cadetsInspected",
                    (SELECT COUNT(dr.fk_inspection)
                       FROM inspection.deregistration dr
                      WHERE dr.fk_inspection = i.id) as "deregisteredCadets",
                    (SELECT COUNT(c.id)
                       FROM base.cadet c
                      WHERE c.fk_assosiation = i.fk_assosiation
                        AND c.date_created <= i.date::date
                      AND (c.resigned_at IS NULL
                        OR c.resigned_at > (i.date || ' ' || COALESCE(i.time_end, '23:59'))::timestamp)
                      AND (c.deleted_at IS NULL
                        OR c.deleted_at > (i.date || ' ' || COALESCE(i.time_end, '23:59'))::timestamp)) as "activeCadets",
         	        (SELECT COUNT(cd.id)
                       FROM inspection.deficiency cd
                      WHERE cd.fk_inspection_resolved = i.id) as "newlyResolvedDeficiencies",
                    (SELECT COUNT(cd2.id)
                       FROM inspection.deficiency cd2
                      WHERE cd2.fk_inspection_created = i.id) as "newDeficiencies",
                    (SELECT COUNT(cd3.id)
                       FROM inspection.deficiency cd3
                       JOIN inspection.deficiency_type dt
                         ON cd3.fk_deficiency_type = dt.id
                      WHERE to_char(cd3.date_created, 'YYYY-MM-DD') <= i.date
                        AND dt.fk_assosiation = i.fk_assosiation
          	  	        AND	(cd3.date_resolved IS NULL 
                         OR to_char(cd3.date_resolved, 'YYYY-MM-DD') > i.date)) as "activeDeficiencies"
               FROM inspection.inspection i
           GROUP BY i.id
             HAVING i.id = ${id}`
    ;

  // Must use the same organisation and date rule as "activeDeficiencies" in getInspectionInformation
  getActiveDeficiencyList = (id: string, client: Prisma.TransactionClient): Promise<InspectionReviewDeficiency[]> =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    client.$queryRaw<any[]>`
       SELECT v.*,
	            CASE
		            WHEN v."fk_inspectionCreated" = ${id}
		            THEN 1
		            ELSE 0
	            END as "new",
	            c.lastname,
	            c.firstname,
	            dt.dependent,
	            dt.relation
           FROM inspection.v_deficiency_by_cadet v
           JOIN inspection.deficiency_type dt ON v."fk_deficiencyType" = dt.id
           JOIN inspection.inspection i ON i.fk_assosiation = dt.fk_assosiation
      LEFT JOIN base.cadet c ON c.id = v.fk_cadet
          WHERE i.id = ${id}
            AND to_char(v."dateCreated", 'YYYY-MM-DD') <= i.date
            AND (v."dateResolved" IS NULL
             OR to_char(v."dateResolved", 'YYYY-MM-DD') > i.date)
        `.then((queryList) => queryList.map(d => ({
      id: d.id,
      comment: d.comment,
      description: d.description,
      dateCreated: d.dateCreated,
      new: d.new,
      deficiencyType: {
        id: d.fk_deficiencyType,
        name: d.typeName,
        dependent: d.dependent,
        relation: d.relation,
      },
      cadet: d.fk_cadet ? {
        id: d.fk_cadet,
        firstname: d.firstname,
        lastname: d.lastname,
      } : undefined
    })));

  getInspectionReviewCadetList = (fk_assosiation: string, inspectionId: string, date: string, timeStart: string, client: Prisma.TransactionClient): Promise<InspectionReviewCadet[]> =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    client.$queryRaw<any[]>`
         SELECT c."id" as "cadetId",
                c."firstname",
                c."lastname",
	 		          lci."date" as "lastInspectionDate",
                lci."uniform_complete" as "uniformComplete",
                lci."id" as "lastInspectionId",
                counts."openDeficiencies",
                counts."overalClosedDeficiencies",
                counts."newlyClosedDeficiencies",
                CASE
                    WHEN lci.id = ${inspectionId} THEN 'inspected'
                    WHEN dr.fk_inspection IS NOT NULL THEN 'excused'
                    ELSE 'missing'
                END AS "attendanceStatus"
           FROM base.cadet c
      LEFT JOIN (SELECT i."date", i."id", ci.uniform_complete, ci.fk_cadet
                   FROM inspection.cadet_inspection ci
                   JOIN inspection.inspection i
                     ON ci.fk_inspection = i.id
                   JOIN (SELECT ci2.fk_cadet, MAX(i2.date) as "lastDate"
                           FROM inspection.cadet_inspection ci2
                           JOIN inspection.inspection i2
                             ON ci2.fk_inspection = i2.id
                          WHERE i2.date <= ${date}
                       GROUP BY ci2.fk_cadet) as li
                     ON ci.fk_cadet = li.fk_cadet
                    AND i.date = li."lastDate") as "lci"
             ON lci."fk_cadet" = c."id"
	  LEFT JOIN (SELECT "fk_cadet",
				    	SUM(
                CASE WHEN ("dateResolved" IS NULL OR "dateResolved" > ${dayjs(date).toDate()})
							  THEN 1 
							  ELSE 0 END
              ) as "openDeficiencies",
              SUM(
                CASE WHEN("dateResolved" IS NOT NULL AND "dateResolved" <= ${dayjs(date).toDate()})
							  THEN 1 
							  ELSE 0 END
              ) as "overalClosedDeficiencies",
              SUM(
                CASE WHEN ("fk_inspectionResolved" = ${inspectionId})
							  THEN 1 
							  ELSE 0 END
              ) as "newlyClosedDeficiencies"
			       FROM inspection.v_deficiency_by_cadet
				  WHERE "dateCreated" <= ${dayjs(date).toDate()}
			   GROUP BY "fk_cadet") as "counts"
	         ON counts.fk_cadet = c.id
      LEFT JOIN inspection.deregistration dr
             ON dr.fk_cadet = c.id AND dr.fk_inspection = ${inspectionId}
          WHERE c.fk_assosiation= ${fk_assosiation}
            AND c.date_created <= ${date}::date
            AND (c.resigned_at IS NULL OR c.resigned_at > (${date} || ' ' || ${timeStart})::timestamp)
            AND (c.deleted_at IS NULL OR c.deleted_at > (${date} || ' ' || ${timeStart})::timestamp)
    `.then(list => list.map(d => ({
      cadet: {
        id: d.cadetId,
        firstname: d.firstname,
        lastname: d.lastname,
      },
      lastInspection: d.lastInspectionId ? {
        id: d.lastInspectionId,
        date: d.lastInspectionDate,
        uniformComplete: d.uniformComplete,
      } : undefined,
      activeDeficiencyCount: Number(d.openDeficiencies),
      newlyClosedDeficiencyCount: Number(d.newlyClosedDeficiencies),
      overalClosedDeficiencyCount: Number(d.overalClosedDeficiencies),
      attendanceStatus: d.attendanceStatus as 'inspected' | 'excused' | 'missing',
    })));
}
