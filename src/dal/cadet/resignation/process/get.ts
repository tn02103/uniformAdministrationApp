import { genericSANoDataValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { CadetWithNonNullResignationProcess, CadetWithResignationProcess, cadetWithResignationProcessArgs } from "@/types/resignationProcessTypes";

/**
 * Returns all unfinished return processes for the caller's organisation,
 * including cadet info, template info, and checklist item statuses.
 * @returns list of active ReturnProcess records
 */
export const getMembersWithActiveResignationProcessList = (): Promise<CadetWithNonNullResignationProcess[]> => genericSANoDataValidator(AuthRole.materialManager)
    .then(([{ assosiation }]) =>
        prisma.cadet.findMany({
            ...cadetWithResignationProcessArgs,
            where: { fk_assosiation: assosiation, status: "RESIGNING", resignationProcess: { is: { finishedAt: null } } },
        })).then(data => ([
            ...data.filter((cadet: CadetWithResignationProcess) => cadet.resignationProcess !== null)
        ] as CadetWithNonNullResignationProcess[]));

/**
 * DAL-Function. 
 * Returns all resigned members for the caller's organisation,
 * including cadet info and resignation process details.
 * Excludes cadets who are still in the process of resigning.
 * Sorted by the date the resignation was finished, newest first:
 * `resignationProcess.finishedAt` for members with a process, `resignedAt` for direct resignations.
 * @returns list of resigned Cadet records with resignation process details
 */
export const getResignedMemberlist = (): Promise<CadetWithResignationProcess[]> => genericSANoDataValidator(AuthRole.materialManager)
    .then(([{ assosiation }]) =>
        prisma.cadet.findMany({
            ...cadetWithResignationProcessArgs,
            where: { fk_assosiation: assosiation, status: "RESIGNED" },
        })).then(data => data.toSorted((a, b) => getResignationFinishedTime(b) - getResignationFinishedTime(a)));

/**
 * Point in time the resignation was finished. Members without any date are sorted to the end.
 */
const getResignationFinishedTime = (member: CadetWithResignationProcess) =>
    (member.resignationProcess?.finishedAt ?? member.resignedAt)?.getTime() ?? 0;
