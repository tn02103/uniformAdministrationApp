import dayjs from "@/lib/dayjs";

/**
 * Absolute distance between two points in time in minutes.
 * For assertions on timestamps the code under test sets itself ("now + 7 days"):
 * `expect(minutesApart(token.endOfLife, dayjs().add(7, 'days'))).toBeLessThanOrEqual(1)`
 */
export const minutesApart = (a: Date | dayjs.Dayjs, b: Date | dayjs.Dayjs): number =>
    Math.abs(dayjs(a).diff(b, 'minutes'));
