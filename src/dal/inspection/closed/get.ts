"use server";

import { genericSANoDataValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { ClosedInspectionSummary } from "@/types/deficiencyTypes";
import { savedAttendanceQuery } from "../_result";

export const getClosedInspectionList = async (): Promise<ClosedInspectionSummary[]> =>
    genericSANoDataValidator(AuthRole.materialManager)
        .then(async ([user]) => {
            const rows = await prisma.$queryRaw<{
                id: string;
                name: string;
                date: string;
                time_start: string;
                time_end: string;
                activeCadets: number;
                cadetsInspected: number;
                deregisteredCadets: number;
                resignedCadets: number;
                missingCadets: number;
                uniformCompleteCount: number;
            }[]>`
                SELECT i.id,
                       i.name,
                       i.date,
                       i.time_start,
                       i.time_end,
                       COUNT(*) FILTER (WHERE a."status" NOT IN ('resigning', 'resigned'))::int AS "activeCadets",
                       COUNT(*) FILTER (WHERE a."status" = 'inspected')::int AS "cadetsInspected",
                       COUNT(*) FILTER (WHERE a."status" = 'excused')::int AS "deregisteredCadets",
                       COUNT(*) FILTER (WHERE a."status" IN ('resigning', 'resigned'))::int AS "resignedCadets",
                       COUNT(*) FILTER (WHERE a."status" = 'missing')::int AS "missingCadets",
                       COUNT(*) FILTER (WHERE a."status" = 'inspected' AND a."uniformState" = 'complete')::int AS "uniformCompleteCount"
                  FROM inspection.inspection i
             LEFT JOIN (${savedAttendanceQuery(user.assosiation)}) a ON a."inspectionId" = i.id
                 WHERE i.fk_assosiation = ${user.assosiation}
                   AND i.time_end IS NOT NULL
              GROUP BY i.id
              ORDER BY i.date DESC
            `;

            return rows.map(({ time_start, time_end, uniformCompleteCount, ...row }): ClosedInspectionSummary => ({
                ...row,
                timeStart: time_start,
                timeEnd: time_end,
                uniformCompletePercent: row.cadetsInspected > 0
                    ? Math.round(uniformCompleteCount / row.cadetsInspected * 1000) / 10
                    : NaN,
            }));
        });
