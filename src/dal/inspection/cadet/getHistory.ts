"use server";

import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { CadetInspectionHistoryRow } from "@/types/inspectionTypes";
import { savedResultWhere } from "../_result";
import { getInspectionsByCadetSchema } from "@/zod/inspection";

export const getInspectionsByCadet = async (data: { cadetId: string }): Promise<CadetInspectionHistoryRow[]> =>
    genericSAValidator(
        AuthRole.materialManager,
        data,
        getInspectionsByCadetSchema,
        { cadetId: data.cadetId },
    ).then(async ([{ assosiation }, { cadetId }]) => {
        const results = await prisma.cadetInspection.findMany({
            where: { ...savedResultWhere(assosiation), fk_cadet: cadetId },
            include: { inspection: { select: { date: true } } },
            orderBy: { inspection: { date: 'desc' } },
        });

        return results.map((result): CadetInspectionHistoryRow => ({
            id: result.fk_inspection,
            date: result.inspection.date,
            attendanceState: result.status,
            uniformComplete: result.status === 'inspected' ? result.uniformState === 'complete' : null,
            unresolvedCount: result.activeDeficiencies!,
            resolvedCount: result.resolvedDeficiencies!,
            newlyCreatedCount: result.createdDeficiencies!,
        }));
    });
