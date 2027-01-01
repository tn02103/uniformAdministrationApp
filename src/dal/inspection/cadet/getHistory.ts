"use server";

import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { CadetInspectionHistoryRow } from "@/types/inspectionTypes";
import { inspectionAttendanceQuery } from "../_attendance";
import { getInspectionsByCadetSchema } from "@/zod/inspection";

export const getInspectionsByCadet = async (data: { cadetId: string }): Promise<CadetInspectionHistoryRow[]> =>
    genericSAValidator(
        AuthRole.materialManager,
        data,
        getInspectionsByCadetSchema,
        { cadetId: data.cadetId },
    ).then(async ([{ assosiation }, { cadetId }]) => {
        const rows = await prisma.$queryRaw<{
            id: string;
            date: string;
            attendanceState: CadetInspectionHistoryRow['attendanceState'];
            uniformComplete: boolean | null;
            unresolvedCount: bigint;
            resolvedCount: bigint;
            newlyCreatedCount: bigint;
        }[]>`
            SELECT i.id,
                   i.date,
                   a."status" AS "attendanceState",
                   a."uniformComplete",
                   COALESCE((SELECT COUNT(*) FROM inspection.v_deficiency_by_cadet v
                              WHERE v."fk_cadet" = ${cadetId}
                                AND v."fk_inspectionCreated" = i.id), 0) AS "newlyCreatedCount",
                   COALESCE((SELECT COUNT(*) FROM inspection.v_deficiency_by_cadet v
                              WHERE v."fk_cadet" = ${cadetId}
                                AND v."fk_inspectionResolved" = i.id), 0) AS "resolvedCount",
                   COALESCE((SELECT COUNT(*) FROM inspection.v_deficiency_by_cadet v
                              WHERE v."fk_cadet" = ${cadetId}
                                AND v."dateCreated" <= i.date::date
                                AND (v."dateResolved" IS NULL OR v."dateResolved" > i.date::date)), 0) AS "unresolvedCount"
              FROM inspection.inspection i
              JOIN (${inspectionAttendanceQuery(assosiation, { cadetId })}) a ON a."inspectionId" = i.id
             WHERE i.fk_assosiation = ${assosiation}
               AND i.time_end IS NOT NULL
             ORDER BY i.date DESC
        `;

        return rows.map((row): CadetInspectionHistoryRow => ({
            id: row.id,
            date: row.date,
            attendanceState: row.attendanceState,
            uniformComplete: row.uniformComplete,
            unresolvedCount: Number(row.unresolvedCount),
            resolvedCount: Number(row.resolvedCount),
            newlyCreatedCount: Number(row.newlyCreatedCount),
        }));
    });
