import { InspectionReview, InspectionReviewCadet, InspectionReviewDeficiency, InspectionReviewDeficiencyType } from "@/types/deficiencyTypes";
import { Prisma } from "@/prisma/client";
import { localDay } from "./_attendance";
import { savedAttendanceQuery } from "./_result";

export class DBQuery {
  /**
   * All data of the report of a closed inspection. Everything about the single members is the result saved when it was closed.
   * Pass `prisma` where possible: the queries only run in parallel on
   * separate connections, inside a transaction they share one and run one after the other.
   */
  getInspectionReviewData = async (fk_assosiation: string, id: string, client: Prisma.TransactionClient) => {
    const insp = await this.getInspectionInformation(id, client).then(d => d[0]);
    const [activeDeficiencieList, memberList, resignations, missingFigures, deficiencyTypeCounts] = await Promise.all([
      this.getActiveDeficiencyList(id, client),
      this.getInspectionReviewCadetList(fk_assosiation, id, insp.date, client),
      this.getResignationFigures(fk_assosiation, insp.date, client),
      this.getMissingInARow(fk_assosiation, id, insp.date, client),
      this.getDeficiencyTypeCounts(fk_assosiation, id, insp.date, client),
    ]);
    const cadetList: InspectionReviewCadet[] = memberList.map(m => m.reviewCadet);
    // resigning and resigned members only count as resignations, also if they were inspected or excused
    const activeMembers = memberList.filter(({ reviewCadet: c }) => c.attendanceStatus !== 'resigning' && c.attendanceStatus !== 'resigned');
    const countAttendance = (status: InspectionReviewCadet['attendanceStatus']) =>
      cadetList.filter(c => c.attendanceStatus === status).length;
    const sumActive = (dependent: InspectionReviewDeficiencyType['dependent']) =>
      deficiencyTypeCounts.filter(t => t.dependent === dependent).reduce((sum, t) => sum + t.active, 0);
    return {
      id: id,
      date: insp.date,
      name: insp.name,
      timeStart: insp.time_start,
      timeEnd: insp.time_end,
      activeCadets: activeMembers.length,
      cadetsInspected: countAttendance('inspected'),
      deregisteredCadets: countAttendance('excused'),
      resignedCadets: countAttendance('resigning') + countAttendance('resigned'),
      missingCadets: countAttendance('missing'),
      ...missingFigures,
      incompleteUniformCadets: activeMembers.filter(m => m.missingItems > 0).length,
      reserveItemsIssued: activeMembers.reduce((sum, m) => sum + m.reserveItems, 0),
      ...resignations,
      newDeficiencies: Number(insp.newDeficiencies) ?? 0,
      activeDeficiencies: Number(insp.activeDeficiencies) ?? 0,
      resolvedDeficiencies: Number(insp.newlyResolvedDeficiencies) ?? 0,
      activeUniformDeficiencies: sumActive('uniform'),
      activeCadetDeficiencies: sumActive('cadet'),
      deficiencyTypeCounts,
      cadetsWithOpenDeficiencies: activeMembers.filter(m => m.reviewCadet.activeDeficiencyCount > 0).length,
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
   * Resignations around the given day (YYYY-MM-DD): processes open before it, resignations started and finished on it
   * (direct ones without a process count as both), processes open after it, and how many of those members still hold items.
   * So openBefore + started = finished + active. Cancelled processes are deleted and not counted at all.
   */
  private getResignationFigures = async (organisationId: string, date: string, client: Prisma.TransactionClient) => {
    const [figures] = await client.$queryRaw<{
      resignationsOpenBefore: number,
      resignationsStarted: number,
      resignationsFinished: number,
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
                FROM base.resignation_process p
               WHERE p.fk_assosiation = ${organisationId}
                 AND ${localDay('p."createdAt"')} < ${date}::date
                 AND (p."finishedAt" IS NULL OR ${localDay('p."finishedAt"')} >= ${date}::date)) AS "resignationsOpenBefore",
             (SELECT COUNT(*)::int
                FROM base.cadet c
           LEFT JOIN base.resignation_process p ON p."cadetId" = c.id
               WHERE c.fk_assosiation = ${organisationId}
                 AND CASE WHEN p.id IS NULL
                          THEN ${localDay('c.resigned_at')}
                          ELSE ${localDay('p."finishedAt"')} END = ${date}::date) AS "resignationsFinished",
             (SELECT COUNT(*)::int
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
   * Members missing in this inspection and in at least the 1, 2 and 3 closed ones before it.
   * Deregistered, or not a member yet, ends the row. 0 if there are not enough earlier inspections.
   */
  private getMissingInARow = async (organisationId: string, inspectionId: string, date: string, client: Prisma.TransactionClient) => {
    const previous = await client.inspection.findMany({
      where: { fk_assosiation: organisationId, date: { lt: date }, timeEnd: { not: null } },
      orderBy: { date: 'desc' },
      take: 3,
      select: { id: true },
    });
    const inspectionIds = [inspectionId, ...previous.map(i => i.id)];

    const missing = await client.$queryRaw<{ cadetId: string, inspectionId: string }[]>`
      SELECT a."cadetId", a."inspectionId"
        FROM (${savedAttendanceQuery(organisationId)}) a
       WHERE a."inspectionId" IN (${Prisma.join(inspectionIds)})
         AND a."status" = 'missing'`;
    const missingIn = inspectionIds.map(id => new Set(missing.filter(m => m.inspectionId === id).map(m => m.cadetId)));
    const count = (times: number) => missingIn.length < times
      ? 0
      : [...missingIn[0]].filter(cadetId => missingIn.slice(0, times).every(set => set.has(cadetId))).length;

    return {
      missingTwiceCadets: count(2),
      missingThreeTimesCadets: count(3),
      missingFourTimesCadets: count(4),
    };
  }

  /** Deficiencies per type, most open ones first. Same rules as the totals in getInspectionInformation, so they add up to them. */
  private getDeficiencyTypeCounts = (organisationId: string, inspectionId: string, date: string, client: Prisma.TransactionClient) =>
    client.$queryRaw<InspectionReviewDeficiencyType[]>`
      SELECT *
        FROM (SELECT dt.id,
                     dt.name,
                     dt.dependent::text AS "dependent",
                     COUNT(*) FILTER (WHERE d.date_created <= ${date}::date
                                        AND (d.date_resolved IS NULL OR d.date_resolved > ${date}::date))::int AS "active",
                     COUNT(*) FILTER (WHERE d.fk_inspection_created = ${inspectionId})::int AS "created",
                     COUNT(*) FILTER (WHERE d.fk_inspection_resolved = ${inspectionId})::int AS "resolved"
                FROM inspection.deficiency d
                JOIN inspection.deficiency_type dt ON dt.id = d.fk_deficiency_type
               WHERE dt.fk_assosiation = ${organisationId}
            GROUP BY dt.id) t
       WHERE t."active" + t."created" + t."resolved" > 0
    ORDER BY t."active" DESC, t.name`;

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

  getInspectionReviewCadetList = (fk_assosiation: string, inspectionId: string, date: string, client: Prisma.TransactionClient): Promise<{ reviewCadet: InspectionReviewCadet, missingItems: number, reserveItems: number }[]> =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    client.$queryRaw<any[]>`
         SELECT c."id" as "cadetId",
                c."firstname",
                c."lastname",
	 		          lci."date" as "lastInspectionDate",
                lci."id" as "lastInspectionId",
                counts."overalClosedDeficiencies",
                attendance.*
           FROM (${savedAttendanceQuery(fk_assosiation, { inspectionId })}) attendance
           JOIN base.cadet c ON c.id = attendance."cadetId"
      LEFT JOIN (SELECT i."date", i."id", ci.fk_cadet
                   FROM inspection.cadet_inspection ci
                   JOIN inspection.inspection i
                     ON ci.fk_inspection = i.id
                   JOIN (SELECT ci2.fk_cadet, MAX(i2.date) as "lastDate"
                           FROM inspection.cadet_inspection ci2
                           JOIN inspection.inspection i2
                             ON ci2.fk_inspection = i2.id
                          WHERE i2.date <= ${date}
                            AND ci2.inspector IS NOT NULL
                       GROUP BY ci2.fk_cadet) as li
                     ON ci.fk_cadet = li.fk_cadet
                    AND i.date = li."lastDate"
                  WHERE ci.inspector IS NOT NULL) as "lci"
             ON lci."fk_cadet" = c."id"
      LEFT JOIN (SELECT "fk_cadet", COUNT(*) as "overalClosedDeficiencies"
                   FROM inspection.v_deficiency_by_cadet
                  WHERE "dateCreated" <= ${date}::date
                    AND "dateResolved" <= ${date}::date
               GROUP BY "fk_cadet") as "counts"
             ON counts.fk_cadet = c.id
          WHERE c.fk_assosiation= ${fk_assosiation}
    `.then(list => list.map(d => ({
      reviewCadet: {
        cadet: {
          id: d.cadetId,
          firstname: d.firstname,
          lastname: d.lastname,
        },
        lastInspection: d.lastInspectionId ? {
          id: d.lastInspectionId,
          date: d.lastInspectionDate,
        } : undefined,
        activeDeficiencyCount: d.activeDeficiencies,
        newlyClosedDeficiencyCount: d.resolvedDeficiencies,
        overalClosedDeficiencyCount: Number(d.overalClosedDeficiencies ?? 0),
        attendanceStatus: d.status as InspectionReviewCadet['attendanceStatus'],
        uniformState: d.uniformState as InspectionReviewCadet['uniformState'],
      },
      missingItems: d.missingItems,
      reserveItems: d.reserveItems,
    })));
}
