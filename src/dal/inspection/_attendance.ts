import { InspectionAttendanceStatus, Prisma } from "@/prisma/client";
import { getInspectionDay } from "./_day";

/**
 * The one rule for who counts in an inspection, and how (#739). Calculated from the current data, so only for running
 * inspections and for saving the result when one is closed. Closed inspections are read from `cadet_inspection` (#869).
 *
 * | Resignation                               | inspected  | excused    | neither    |
 * |-------------------------------------------|------------|------------|------------|
 * | finished before the inspection day        | not listed | not listed | not listed |
 * | finished on it                            | resigned   | resigned   | resigned   |
 * | started before or on it, and still open   | resigning  | resigning  | resigning  |
 * | started after it, or never                | inspected  | excused    | missing    |
 *
 * A resignation always wins: `resigning` and `resigned` members are listed, but never count as active, inspected or excused.
 * Both are the state at the end of the inspection day: a process finished later stays `resigning` in that inspection.
 *
 * Uses the dates and not `cadet.status`, so later changes of the member do not change past inspections.
 */
export const getInspectionAttendance = async (
    fk_assosiation: string,
    inspection: { id: string, date: string },
    client: Prisma.TransactionClient,
) => {
    const day = getInspectionDay(inspection.date);
    const cadets = await client.cadet.findMany({
        where: { fk_assosiation },
        select: {
            id: true,
            createdAt: true,
            resignedAt: true,
            deletedAt: true,
            resignationProcess: { select: { finishedAt: true } },
            cadetInspection: { where: { fk_inspection: inspection.id, status: 'inspected' }, select: { id: true } },
            deregistrations: { where: { fk_inspection: inspection.id }, select: { fk_cadet: true } },
        },
    });

    const getStatus = (cadet: typeof cadets[number]): InspectionAttendanceStatus | null => {
        // deletedAt is only the fallback for members deleted without a resignation
        const resignedAt = cadet.resignedAt ?? cadet.deletedAt;
        if (resignedAt && resignedAt < day.end) {
            // without a process the resignation is finished on the day it started
            const finishedAt = cadet.resignationProcess ? cadet.resignationProcess.finishedAt : resignedAt;
            if (!finishedAt || finishedAt >= day.end) return 'resigning';
            return finishedAt >= day.start ? 'resigned' : null;
        }
        if (cadet.cadetInspection.length > 0) return 'inspected';
        if (cadet.createdAt > day.date) return null;
        return cadet.deregistrations.length > 0 ? 'excused' : 'missing';
    };

    return cadets.flatMap(cadet => {
        const status = getStatus(cadet);
        return status ? [{ cadetId: cadet.id, status }] : [];
    });
};
