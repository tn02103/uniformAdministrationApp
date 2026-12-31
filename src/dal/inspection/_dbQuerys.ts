import { InspectionReview, InspectionReviewCadet, InspectionReviewDeficiency } from "@/types/deficiencyTypes";
import { Prisma } from "@/prisma/client";
import { inspectionAttendanceQuery, localDay } from "./_attendance";

export class DBQuery {
  /**
   * All data of the inspection report. Pass `prisma` where possible: the queries only run in parallel on
   * separate connections, inside a transaction they share one and run one after the other.
   */
  getInspectionReviewData = async (fk_assosiation: string, id: string, client: Prisma.TransactionClient) => {
    const insp = await this.getInspectionInformation(id, client).then(d => d[0]);
    const [activeDeficiencieList, cadetList, resignations, uniformFigures, missingTwiceCadets] = await Promise.all([
      this.getActiveDeficiencyList(id, client),
      this.getInspectionReviewCadetList(fk_assosiation, id, insp.date, client),
      this.getResignationFigures(fk_assosiation, insp.date, client),
      this.getUniformFigures(fk_assosiation, id, insp.date, client),
      this.getMissingTwiceCount(fk_assosiation, id, insp.date, client),
    ]);
    // members resigning that day who did not attend only count as resignations
    const activeCadetList = cadetList.filter(c => c.attendanceStatus !== 'resigned');
    const countAttendance = (status: InspectionReviewCadet['attendanceStatus']) =>
      cadetList.filter(c => c.attendanceStatus === status).length;
    return {
      id: id,
      date: insp.date,
      name: insp.name,
      timeStart: insp.time_start,
      timeEnd: insp.time_end,
      activeCadets: activeCadetList.length,
      cadetsInspected: countAttendance('inspected'),
      deregisteredCadets: countAttendance('excused'),
      resignedCadets: countAttendance('resigned'),
      missingCadets: countAttendance('missing'),
      missingTwiceCadets,
      ...uniformFigures,
      ...resignations,
      newDeficiencies: Number(insp.newDeficiencies) ?? 0,
      activeDeficiencies: Number(insp.activeDeficiencies) ?? 0,
      resolvedDeficiencies: Number(insp.newlyResolvedDeficiencies) ?? 0,
      cadetsWithOpenDeficiencies: activeCadetList.filter(c => c.activeDeficiencyCount > 0).length,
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
      newlyResolvedDeficiencies: bigint,
      newDeficiencies: bigint,
      activeDeficiencies: bigint
    }[]>`
             SELECT i.id,
                    i.name,
        	          i.date,
                    i.time_start,
                    i.time_end,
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

  /**
   * Resignations as of the end of the given day (YYYY-MM-DD):
   * started that day (with or without a process), processes still running, and how many of those members still hold items.
   */
  private getResignationFigures = async (organisationId: string, date: string, client: Prisma.TransactionClient) => {
    const [figures] = await client.$queryRaw<{
      resignationsStarted: number,
      resignationsActive: number,
      resignationsWithOpenItems: number,
    }[]>`
      WITH active AS (
          SELECT p."cadetId"
            FROM base.resignation_process p
           WHERE p.fk_assosiation = ${organisationId}
             AND ${localDay('p."createdAt"')} <= ${date}::date
             AND (p."finishedAt" IS NULL OR ${localDay('p."finishedAt"')} > ${date}::date)
      )
      SELECT (SELECT COUNT(*)::int
                FROM base.cadet c
               WHERE c.fk_assosiation = ${organisationId}
                 AND ${localDay('c.resigned_at')} = ${date}::date) AS "resignationsStarted",
             (SELECT COUNT(*)::int FROM active) AS "resignationsActive",
             (SELECT COUNT(*)::int
                FROM active a
               WHERE EXISTS (SELECT 1
                               FROM base.uniform_issued ui
                              WHERE ui.fk_cadet = a."cadetId"
                                AND ui.date_issued <= ${date}::date
                                AND (ui.date_returned IS NULL OR ui.date_returned > ${date}::date))
                  OR EXISTS (SELECT 1
                               FROM base.material_issued mi
                              WHERE mi.fk_cadet = a."cadetId"
                                AND ${localDay('mi.date_issued')} <= ${date}::date
                                AND (mi.date_returned IS NULL OR ${localDay('mi.date_returned')} > ${date}::date))
             ) AS "resignationsWithOpenItems"`;
    return figures;
  }

  /**
   * Uniform of the active members as of the end of the given day (YYYY-MM-DD). Same rules as `getUniformCountByType`:
   * a member misses items if any type has fewer issued than `issued_default`; the generation's reserve flag counts too.
   * `issued_default` and the reserve flags have no history, changing them also changes the figures of old reports.
   */
  private getUniformFigures = async (organisationId: string, inspectionId: string, date: string, client: Prisma.TransactionClient) => {
    const [figures] = await client.$queryRaw<{
      incompleteUniformCadets: number,
      reserveItemsIssued: number,
    }[]>`
      WITH members AS (
          SELECT a."cadetId"
            FROM (${inspectionAttendanceQuery(organisationId, { inspectionId })}) a
           WHERE a."status" <> 'resigned'
      ), types AS (
          SELECT ut.id, ut.issued_default, ut.using_generation
            FROM base.uniform_type ut
           WHERE ut.fk_assosiation = ${organisationId}
             AND (ut.recdelete IS NULL OR ${localDay('ut.recdelete')} > ${date}::date)
      ), issued AS (
          SELECT ui.fk_cadet,
                 u.fk_uniform_type,
                 u."isReserve" OR (t.using_generation AND COALESCE(g."isReserve", false)) AS "isReserve"
            FROM base.uniform_issued ui
            JOIN members m ON m."cadetId" = ui.fk_cadet
            JOIN base.uniform u ON u.id = ui.fk_uniform
            JOIN types t ON t.id = u.fk_uniform_type
       LEFT JOIN base.uniform_generation g ON g.id = u.fk_generation
           WHERE (u.recdelete IS NULL OR ${localDay('u.recdelete')} > ${date}::date)
             AND ui.date_issued <= ${date}::date
             AND (ui.date_returned IS NULL OR ui.date_returned > ${date}::date)
      )
      SELECT (SELECT COUNT(*)::int
                FROM members m
               WHERE EXISTS (SELECT 1
                               FROM types t
                              WHERE t.issued_default > (SELECT COUNT(*)
                                                          FROM issued i
                                                         WHERE i.fk_cadet = m."cadetId"
                                                           AND i.fk_uniform_type = t.id))) AS "incompleteUniformCadets",
             (SELECT COUNT(*)::int FROM issued WHERE "isReserve") AS "reserveItemsIssued"`;
    return figures;
  }

  /** Members missing in this inspection and in the closed one before it. 0 if there is no earlier inspection. */
  private getMissingTwiceCount = async (organisationId: string, inspectionId: string, date: string, client: Prisma.TransactionClient) => {
    const previous = await client.inspection.findFirst({
      where: { fk_assosiation: organisationId, date: { lt: date }, timeEnd: { not: null } },
      orderBy: { date: 'desc' },
      select: { id: true },
    });
    if (!previous) return 0;

    const [{ count }] = await client.$queryRaw<{ count: number }[]>`
      SELECT COUNT(*)::int AS "count"
        FROM (${inspectionAttendanceQuery(organisationId, { inspectionId })}) a
        JOIN (${inspectionAttendanceQuery(organisationId, { inspectionId: previous.id })}) b ON b."cadetId" = a."cadetId"
       WHERE a."status" = 'missing'
         AND b."status" = 'missing'`;
    return count;
  }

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

  getInspectionReviewCadetList = (fk_assosiation: string, inspectionId: string, date: string, client: Prisma.TransactionClient): Promise<InspectionReviewCadet[]> =>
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
                attendance."status" AS "attendanceStatus"
           FROM (${inspectionAttendanceQuery(fk_assosiation, { inspectionId })}) attendance
           JOIN base.cadet c ON c.id = attendance."cadetId"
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
                CASE WHEN ("dateResolved" IS NULL OR "dateResolved" > ${date}::date)
							  THEN 1 
							  ELSE 0 END
              ) as "openDeficiencies",
              SUM(
                CASE WHEN("dateResolved" IS NOT NULL AND "dateResolved" <= ${date}::date)
							  THEN 1 
							  ELSE 0 END
              ) as "overalClosedDeficiencies",
              SUM(
                CASE WHEN ("fk_inspectionResolved" = ${inspectionId})
							  THEN 1 
							  ELSE 0 END
              ) as "newlyClosedDeficiencies"
			       FROM inspection.v_deficiency_by_cadet
				  WHERE "dateCreated" <= ${date}::date
			   GROUP BY "fk_cadet") as "counts"
	         ON counts.fk_cadet = c.id
          WHERE c.fk_assosiation= ${fk_assosiation}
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
      attendanceStatus: d.attendanceStatus as InspectionReviewCadet['attendanceStatus'],
    })));
}
