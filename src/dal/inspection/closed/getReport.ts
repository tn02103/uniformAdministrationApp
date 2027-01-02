"use server";

import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { InspectionReview } from "@/types/deficiencyTypes";
import { getClosedInspectionReportSchema } from "@/zod/inspection";
import { DBQuery } from "../_dbQuerys";

const dbHandler = new DBQuery();

export const getClosedInspectionReport = async (data: { inspectionId: string }): Promise<InspectionReview> =>
    genericSAValidator(
        AuthRole.materialManager,
        data,
        getClosedInspectionReportSchema,
        { inspectionId: data.inspectionId },
    ).then(async ([user, { inspectionId }]) => {
        // the result of the members is saved when the inspection is closed, there is no report before that
        await prisma.inspection.findFirstOrThrow({
            where: { id: inspectionId, fk_assosiation: user.assosiation, timeEnd: { not: null } },
            select: { id: true },
        });
        return dbHandler.getInspectionReviewData(user.assosiation, inspectionId, prisma);
    });
