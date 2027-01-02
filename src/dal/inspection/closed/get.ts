"use server";

import { genericSANoDataValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { ClosedInspectionSummary } from "@/types/deficiencyTypes";
import { InspectionAttendanceStatus, InspectionUniformState } from "@/prisma/client";
import { savedResultWhere } from "../_result";

export const getClosedInspectionList = async (): Promise<ClosedInspectionSummary[]> =>
    genericSANoDataValidator(AuthRole.materialManager)
        .then(async ([user]) => {
            const [inspections, groups] = await Promise.all([
                prisma.inspection.findMany({
                    where: { fk_assosiation: user.assosiation, timeEnd: { not: null } },
                    orderBy: { date: 'desc' },
                }),
                prisma.cadetInspection.groupBy({
                    by: ['fk_inspection', 'status', 'uniformState'],
                    where: savedResultWhere(user.assosiation),
                    _count: true,
                }),
            ]);

            return inspections.map((inspection): ClosedInspectionSummary => {
                const count = (status: InspectionAttendanceStatus, uniformState?: InspectionUniformState) => groups
                    .filter(g => g.fk_inspection === inspection.id && g.status === status && (!uniformState || g.uniformState === uniformState))
                    .reduce((sum, g) => sum + g._count, 0);
                const cadetsInspected = count('inspected');
                const deregisteredCadets = count('excused');
                const missingCadets = count('missing');

                return {
                    id: inspection.id,
                    name: inspection.name,
                    date: inspection.date,
                    timeStart: inspection.timeStart!,
                    timeEnd: inspection.timeEnd!,
                    activeCadets: cadetsInspected + deregisteredCadets + missingCadets,
                    cadetsInspected,
                    deregisteredCadets,
                    resignedCadets: count('resigning') + count('resigned'),
                    missingCadets,
                    uniformCompletePercent: cadetsInspected > 0
                        ? Math.round(count('inspected', 'complete') / cadetsInspected * 1000) / 10
                        : NaN,
                };
            });
        });
