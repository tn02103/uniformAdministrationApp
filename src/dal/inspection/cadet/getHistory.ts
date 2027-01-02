"use server";

import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { CadetInspectionHistoryRow } from "@/types/inspectionTypes";
import { InspectionUniformState } from "@/prisma/client";
import { savedAttendanceQuery } from "../_result";
import { getInspectionsByCadetSchema } from "@/zod/inspection";

export const getInspectionsByCadet = async (data: { cadetId: string }): Promise<CadetInspectionHistoryRow[]> =>
    genericSAValidator(
        AuthRole.materialManager,
        data,
        getInspectionsByCadetSchema,
        { cadetId: data.cadetId },
    ).then(async ([{ assosiation }, { cadetId }]) => {
        const rows = await prisma.$queryRaw<(Omit<CadetInspectionHistoryRow, 'uniformComplete'> & {
            uniformState: InspectionUniformState;
        })[]>`
            SELECT i.id,
                   i.date,
                   a."status" AS "attendanceState",
                   a."uniformState",
                   a."activeDeficiencies" AS "unresolvedCount",
                   a."resolvedDeficiencies" AS "resolvedCount",
                   a."createdDeficiencies" AS "newlyCreatedCount"
              FROM inspection.inspection i
              JOIN (${savedAttendanceQuery(assosiation, { cadetId })}) a ON a."inspectionId" = i.id
             WHERE i.fk_assosiation = ${assosiation}
               AND i.time_end IS NOT NULL
             ORDER BY i.date DESC
        `;

        return rows.map(({ uniformState, ...row }): CadetInspectionHistoryRow => ({
            ...row,
            uniformComplete: row.attendanceState === 'inspected' ? uniformState === 'complete' : null,
        }));
    });
