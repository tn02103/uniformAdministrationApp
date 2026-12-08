import dayjs from "@/lib/dayjs";

type ResignedMember = {
    resignedAt: Date | null;
    resignationProcess: { finishedAt: Date | null } | null;
};

/**
 * Date the member left the organisation: the finish date of the resignation process,
 * or `resignedAt` for members who resigned directly without a process.
 */
export const getResignationExitDate = (member: ResignedMember): Date | null =>
    member.resignationProcess ? member.resignationProcess.finishedAt : member.resignedAt;

/**
 * Date from which a resigned member is anonymized by the scheduled job (anonymizationMode AFTER_DAYS).
 * The job runs once a day, so the actual anonymization happens with its first run after this date.
 */
export const getAnonymizationDueDate = (exitDate: Date, anonymizationDelayDays: number): Date =>
    dayjs(exitDate).add(anonymizationDelayDays, "day").toDate();

/** Members whose exit date is before this cutoff are due for anonymization. Inverse of getAnonymizationDueDate. */
export const getAnonymizationCutoff = (now: Date, anonymizationDelayDays: number): Date =>
    dayjs(now).subtract(anonymizationDelayDays, "day").toDate();
