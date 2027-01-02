import dayjs from "@/lib/dayjs";

/**
 * Bounds of an inspection day (YYYY-MM-DD), which is the calendar day in Germany.
 * `date` is for columns with only a date (`@db.Date`), `start` and `end` (exclusive) for timestamps, which are stored in UTC.
 */
export const getInspectionDay = (day: string) => {
    const nextDay = dayjs.utc(day).add(1, 'day').format("YYYY-MM-DD");
    return {
        date: new Date(day),
        start: dayjs.tz(day, "Europe/Berlin").toDate(),
        end: dayjs.tz(nextDay, "Europe/Berlin").toDate(),
    };
};
