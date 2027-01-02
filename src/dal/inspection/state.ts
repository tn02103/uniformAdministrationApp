"use server";
import { genericSANoDataValidator, genericSAValidatorV2 } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { InspectionStatus } from "@/types/deficiencyTypes";
import dayjs from "@/lib/dayjs";
import { unstable_cache } from "next/cache";
import { InspectionAttendanceStatus } from "@/prisma/client";
import { inspectionAttendanceQuery } from "./_attendance";

export const unsecuredGetActiveInspection = async ({ assosiation }: { assosiation: string }) => {
    const activeInspection = await prisma.inspection.findFirst({
        where: {
            fk_assosiation: assosiation,
            date: dayjs().format("YYYY-MM-DD"),
            timeStart: { not: null },
            timeEnd: null,
        },
    });
    return activeInspection;
};

export const getCadetIdList = async () => genericSANoDataValidator(AuthRole.inspector)
    .then(async ([{ assosiation }]) =>
        prisma.cadetInspection.findMany({
            select: {
                fk_cadet: true
            },
            where: {
                status: 'inspected',
                inspection: {
                    fk_assosiation: assosiation,
                    date: dayjs().format("YYYY-MM-DD"),
                    timeEnd: null,
                    timeStart: { not: null },
                },
            },
        }).then((data) => data.map(c => c.fk_cadet))
    );

export const getInspectionState = async (): Promise<InspectionStatus | null> => genericSAValidatorV2(
    AuthRole.user, true, {}
).then(async ({ assosiation, role }) => unstable_cache(async (): Promise<InspectionStatus | null> => {
    if (role === AuthRole.user) return null;
    const today = dayjs().format("YYYY-MM-DD");

    const [inspection, unfinished] = await prisma.$transaction([
        prisma.inspection.findFirst({
            where: {
                fk_assosiation: assosiation,
                date: today,
            }
        }),
        prisma.inspection.findFirst({
            where: {
                fk_assosiation: assosiation,
                timeStart: { not: null },
                timeEnd: null,
                date: { lt: today },
            },
        }),
    ]);
    if (unfinished) {
        return {
            active: false,
            state: 'unfinished',
            id: unfinished.id
        }
    }
    if (!inspection) {
        return {
            active: false,
            state: 'none',
        };
    }
    else if (!inspection.timeStart) {
        return {
            active: false,
            state: 'planned',
        };
    } else if (inspection.timeEnd) {
        return {
            active: false,
            state: 'finished',
        };
    }

    const attendance = await prisma.$queryRaw<{ status: InspectionAttendanceStatus, count: number }[]>`
        SELECT a."status", COUNT(*)::int AS "count"
          FROM (${inspectionAttendanceQuery(assosiation, { inspectionId: inspection.id })}) a
      GROUP BY a."status"`;
    const count = (status: InspectionAttendanceStatus) => attendance.find(a => a.status === status)?.count ?? 0;

    return {
        ...inspection,
        active: true,
        state: 'active',
        inspectedCadets: count('inspected'),
        activeCadets: count('inspected') + count('excused') + count('missing'),
        deregistrations: count('excused'),
        resignedCadets: count('resigning') + count('resigned'),
    }
}, [`serverA.inspectionState.${assosiation}`], {
    revalidate: process.env.STAGE === "DEV" ? 0.0000001 : 30,
    tags: [`serverA.inspectionState.${assosiation}`]
})());
