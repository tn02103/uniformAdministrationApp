import { InspectionReview, InspectionReviewCadet, InspectionReviewDeficiency, InspectionReviewDeficiencyType } from "@/types/deficiencyTypes";
import { Prisma } from "@/prisma/client";
import { getInspectionDay } from "./_day";
import { countDeficienciesByCadet, savedResultWhere } from "./_result";

export class DBQuery {
  /**
   * All data of the report of a closed inspection. Everything about the single members is the result saved when it was closed.
   * Pass `prisma` where possible: the queries only run in parallel on
   * separate connections, inside a transaction they share one and run one after the other.
   */
  getInspectionReviewData = async (fk_assosiation: string, id: string, client: Prisma.TransactionClient) => {
    const inspection = await client.inspection.findFirstOrThrow({ where: { id, fk_assosiation } });
    const { date } = inspection;
    const [activeDeficiencyList, memberList, resignations, missingFigures, deficiencyTypeCounts] = await Promise.all([
      this.getActiveDeficiencyList(fk_assosiation, id, date, client),
      this.getMemberList(fk_assosiation, id, date, client),
      this.getResignationFigures(fk_assosiation, date, client),
      this.getMissingInARow(fk_assosiation, id, date, client),
      this.getDeficiencyTypeCounts(fk_assosiation, id, date, client),
    ]);
    const cadetList: InspectionReviewCadet[] = memberList.map(m => m.reviewCadet);
    // resigning and resigned members only count as resignations, also if they were inspected or excused
    const activeMembers = memberList.filter(({ reviewCadet: c }) => c.attendanceStatus !== 'resigning' && c.attendanceStatus !== 'resigned');
    const countAttendance = (status: InspectionReviewCadet['attendanceStatus']) =>
      cadetList.filter(c => c.attendanceStatus === status).length;
    const sum = (key: 'active' | 'created' | 'resolved', dependent?: InspectionReviewDeficiencyType['dependent']) =>
      deficiencyTypeCounts.filter(t => !dependent || t.dependent === dependent).reduce((total, t) => total + t[key], 0);
    return {
      id: id,
      date,
      name: inspection.name,
      timeStart: inspection.timeStart!,
      timeEnd: inspection.timeEnd!,
      activeCadets: activeMembers.length,
      cadetsInspected: countAttendance('inspected'),
      deregisteredCadets: countAttendance('excused'),
      resignedCadets: countAttendance('resigning') + countAttendance('resigned'),
      missingCadets: countAttendance('missing'),
      ...missingFigures,
      incompleteUniformCadets: activeMembers.filter(m => m.missingItems > 0).length,
      reserveItemsIssued: activeMembers.reduce((sum, m) => sum + m.reserveItems, 0),
      ...resignations,
      newDeficiencies: sum('created'),
      activeDeficiencies: sum('active'),
      resolvedDeficiencies: sum('resolved'),
      activeUniformDeficiencies: sum('active', 'uniform'),
      activeCadetDeficiencies: sum('active', 'cadet'),
      deficiencyTypeCounts,
      cadetsWithOpenDeficiencies: activeMembers.filter(m => m.reviewCadet.activeDeficiencyCount > 0).length,
      cadetList: cadetList,
      activeDeficiencyList,
    } satisfies InspectionReview
  }

  /**
   * Resignations around the given day (YYYY-MM-DD): processes open before it, resignations started and finished on it
   * (direct ones without a process count as both), processes open after it, and how many of those members still hold items.
   * So openBefore + started = finished + active. That only works if all of them use the same start date: `cadet.resignedAt`.
   * Cancelled processes are deleted and not counted at all.
   */
  private getResignationFigures = async (organisationId: string, date: string, client: Prisma.TransactionClient) => {
    const day = getInspectionDay(date);
    const onTheDay = { gte: day.start, lt: day.end };
    const activeProcess = {
      fk_assosiation: organisationId,
      cadet: { resignedAt: { lt: day.end } },
      OR: [{ finishedAt: null }, { finishedAt: { gte: day.end } }],
    } satisfies Prisma.ResignationProcessWhereInput;

    const [resignationsOpenBefore, resignationsStarted, resignationsFinished, resignationsActive, resignationsWithOpenItems] = await Promise.all([
      client.resignationProcess.count({
        where: {
          fk_assosiation: organisationId,
          cadet: { resignedAt: { lt: day.start } },
          OR: [{ finishedAt: null }, { finishedAt: { gte: day.start } }],
        },
      }),
      client.cadet.count({ where: { fk_assosiation: organisationId, resignedAt: onTheDay } }),
      client.cadet.count({
        where: {
          fk_assosiation: organisationId,
          OR: [
            { resignationProcess: { finishedAt: onTheDay } },
            { resignationProcess: null, resignedAt: onTheDay },
          ],
        },
      }),
      client.resignationProcess.count({ where: activeProcess }),
      client.resignationProcess.count({
        where: {
          ...activeProcess,
          cadet: {
            ...activeProcess.cadet,
            OR: [
              {
                uniformIssued: {
                  some: { dateIssued: { lte: day.date }, OR: [{ dateReturned: null }, { dateReturned: { gt: day.date } }] },
                },
              },
              {
                materialIssued: {
                  some: { dateIssued: { lt: day.end }, OR: [{ dateReturned: null }, { dateReturned: { gte: day.end } }] },
                },
              },
            ],
          },
        },
      }),
    ]);
    return { resignationsOpenBefore, resignationsStarted, resignationsFinished, resignationsActive, resignationsWithOpenItems };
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

    const missing = await client.cadetInspection.findMany({
      where: { ...savedResultWhere(organisationId), fk_inspection: { in: inspectionIds }, status: 'missing' },
      select: { fk_cadet: true, fk_inspection: true },
    });
    const missingIn = inspectionIds.map(id => new Set(missing.filter(m => m.fk_inspection === id).map(m => m.fk_cadet)));
    const count = (times: number) => missingIn.length < times
      ? 0
      : [...missingIn[0]].filter(cadetId => missingIn.slice(0, times).every(set => set.has(cadetId))).length;

    return {
      missingTwiceCadets: count(2),
      missingThreeTimesCadets: count(3),
      missingFourTimesCadets: count(4),
    };
  }

  /**
   * Deficiencies per type, most open ones first. The totals of the report are the sums of these numbers.
   * SQL on purpose: three counts with different conditions in one query. Prisma would need three groupBy queries and the types.
   */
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

  // Must use the same organisation and date rule as "active" in getDeficiencyTypeCounts
  private getActiveDeficiencyList = async (organisationId: string, inspectionId: string, date: string, client: Prisma.TransactionClient): Promise<InspectionReviewDeficiency[]> => {
    const day = getInspectionDay(date);
    const member = { select: { id: true, firstname: true, lastname: true } };
    const list = await client.deficiency.findMany({
      where: {
        type: { fk_assosiation: organisationId },
        dateCreated: { lte: day.date },
        OR: [{ dateResolved: null }, { dateResolved: { gt: day.date } }],
      },
      include: {
        type: true,
        cadet: member,
        uniform: { select: { issuedEntries: { where: { dateReturned: null }, select: { cadet: member } } } },
      },
    });
    return list.map(d => ({
      id: d.id,
      comment: d.comment,
      description: d.description,
      dateCreated: d.dateCreated,
      new: d.fk_inspection_created === inspectionId,
      deficiencyType: {
        id: d.type.id,
        name: d.type.name,
        dependent: d.type.dependent,
        relation: d.type.relation,
      },
      // a deficiency of a uniform item belongs to the member who has it now, as in v_deficiency_by_cadet
      cadet: d.cadet ?? d.uniform?.issuedEntries[0]?.cadet,
    }));
  }

  /** Members of the closed inspection with their saved result */
  private getMemberList = async (organisationId: string, inspectionId: string, date: string, client: Prisma.TransactionClient) => {
    const [results, deficiencies] = await Promise.all([
      client.cadetInspection.findMany({
        where: { ...savedResultWhere(organisationId), fk_inspection: inspectionId },
        include: {
          cadet: {
            select: {
              id: true,
              firstname: true,
              lastname: true,
              // the last time the member really was inspected, up to this inspection
              cadetInspection: {
                where: { inspector: { not: null }, inspection: { date: { lte: date } } },
                orderBy: { inspection: { date: 'desc' } },
                take: 1,
                select: { inspection: { select: { id: true, date: true } } },
              },
            },
          },
        },
      }),
      countDeficienciesByCadet(organisationId, { id: inspectionId, date }, client),
    ]);
    return results.map(({ cadet: { cadetInspection, ...cadet }, ...result }) => ({
      reviewCadet: {
        cadet,
        lastInspection: cadetInspection[0]?.inspection,
        activeDeficiencyCount: result.activeDeficiencies!,
        newlyClosedDeficiencyCount: result.resolvedDeficiencies!,
        overalClosedDeficiencyCount: deficiencies.get(cadet.id)?.closed ?? 0,
        attendanceStatus: result.status,
        uniformState: result.uniformState!,
      } satisfies InspectionReviewCadet,
      missingItems: result.missingItems!,
      reserveItems: result.reserveItems!,
    }));
  }
}
