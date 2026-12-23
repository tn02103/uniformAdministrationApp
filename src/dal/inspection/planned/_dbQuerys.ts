
import type { DbTransactionClient } from "@/lib/db";
import dayjs from "@/lib/dayjs";
import { plannedInspectionTypeArgs } from "@/types/inspectionTypes";

export class PlannedInspectionDBQuery {
    plannedInspectionListQuery = (organisationId: string, client: DbTransactionClient) =>
        client.inspection.findMany({
            ...plannedInspectionTypeArgs,
            where: {
                organisationId,
                OR: [
                    { date: { gte: dayjs().format("YYYY-MM-DD") } },
                    { timeStart: null },
                    { timeEnd: null },
                ]
            },
            orderBy: { date: "asc" },
        });
}
