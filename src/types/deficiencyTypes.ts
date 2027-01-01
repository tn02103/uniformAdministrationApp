import { Prisma } from "@/prisma/client";

export const deficiencyTypeArgs = {
    select: {
        id: true,
        name: true,
        dependent: true,
        relation: true,
    }
} satisfies Prisma.DeficiencyTypeFindManyArgs;

export type DeficiencyType = Prisma.DeficiencyTypeGetPayload<typeof deficiencyTypeArgs>;

export interface AdminDeficiencyType extends DeficiencyType {
    resolved: number;
    active: number;
    disabledUser: string;
    disabledDate: Date;
}

export interface Deficiency {
    id?: string;
    typeId: string;
    typeName: string;
    description: string;
    comment: string;
    dateCreated?: Date;
    dateUpdated?: Date;
    dateResolved?: Date | null;
    userCreated?: string;
    userUpdated?: string;
    userResolved?: string | null;
}
export interface CadetDeficiency extends Deficiency {
    fk_cadet: string;
    fk_material?: string;
    fk_uniform?: string;
}
export interface UniformDeficiency extends Deficiency {
    fk_uniform: string;
}

export type CadetInspection = {
    id?: string,
    uniformComplete: boolean,
    oldCadetDeficiencies: Deficiency[],
    newCadetDeficiencies: Deficiency[],
}

export type InspectionStatus = {
    active: false,
    state: 'none' | 'planned' | 'finished'
} | {
    active: false,
    state: 'unfinished',
    id: string,
} | {
    active: true,
    state: 'active',
    id: string,
    date: string,
    inspectedCadets: number,
    activeCadets: number,
    deregistrations: number,
    /** Members with a resignation that is open or was finished today, also if inspected or excused. Not in any other number */
    resignedCadets: number,
}

export type InspectionInformation = {
    id: string,
    date: string,
    cadetsInspected: number,
    newDeficiencies: number,
    activeDeficiencies: number,
    resolvedDeficiencies: number
}

export type InspectionReview = InspectionInformation & {
    name: string;
    date: string,
    timeStart: string,
    timeEnd: string,
    deregisteredCadets: number;
    /** cadetsInspected + deregisteredCadets + missingCadets */
    activeCadets: number;
    /** Members with a resignation that was open or finished that day, also if inspected or excused. Not in any other number */
    resignedCadets: number;
    missingCadets: number;
    /** Members also missing in the previous inspection. Part of missingCadets */
    missingTwiceCadets: number;
    /** Missing in at least the last three inspections, this one included. Part of missingTwiceCadets */
    missingThreeTimesCadets: number;
    /** Missing in at least the last four inspections, this one included. Part of missingThreeTimesCadets */
    missingFourTimesCadets: number;
    /** Active members with fewer uniform items than required, also if they were not inspected */
    incompleteUniformCadets: number;
    /** Reserve items issued to active members */
    reserveItemsIssued: number;
    /** Active members with at least one open deficiency */
    cadetsWithOpenDeficiencies: number;
    /** Processes started before the inspection day and not finished before it */
    resignationsOpenBefore: number;
    /** Resignations finished on the inspection day, direct ones without a process included */
    resignationsFinished: number;
    /** Resignations started on the inspection day, with or without a process */
    resignationsStarted: number;
    /** Resignation processes still running at the end of the inspection day */
    resignationsActive: number;
    /** Members with a running process who still had uniform items or materials issued */
    resignationsWithOpenItems: number;
    /** Open deficiencies of uniform items. Part of activeDeficiencies */
    activeUniformDeficiencies: number;
    /** Open deficiencies of members. Part of activeDeficiencies */
    activeCadetDeficiencies: number;
    /** Only types with at least one deficiency in one of the numbers */
    deficiencyTypeCounts: InspectionReviewDeficiencyType[];
    cadetList: InspectionReviewCadet[];
    activeDeficiencyList: InspectionReviewDeficiency[];
}

export type InspectionReviewCadet = {
    cadet: {
        id: string;
        firstname: string;
        lastname: string;
    };
    lastInspection?: {
        id: string;
        date: string;
    };
    activeDeficiencyCount: number;
    newlyClosedDeficiencyCount: number;
    overalClosedDeficiencyCount: number;
    /** resigning: resignation still open at the end of the inspection day, resigned: finished on that day */
    attendanceStatus: 'inspected' | 'excused' | 'resigning' | 'resigned' | 'missing';
    /** Calculated from the items issued at the end of the inspection day. returned: had items before, but none any more */
    uniformState: 'complete' | 'incomplete' | 'returned';
}

export type InspectionReviewDeficiencyType = {
    id: string;
    name: string;
    dependent: 'cadet' | 'uniform';
    /** open at the end of the inspection day */
    active: number;
    /** created in the inspection */
    created: number;
    /** resolved in the inspection */
    resolved: number;
}

export type ClosedInspectionSummary = {
    id: string;
    name: string;
    date: string;
    timeStart: string;
    timeEnd: string;
    activeCadets: number;
    cadetsInspected: number;
    deregisteredCadets: number;
    resignedCadets: number;
    missingCadets: number;
    uniformCompletePercent: number;
}

export type InspectionReviewDeficiency = {
    id: string,
    cadet?: {
        id: string,
        firstname: string,
        lastname: string,
    },
    description: string,
    deficiencyType: {
        id: string,
        name?: string,
        dependent: string,
        relation: string;
    },
    comment: string,
    dateCreated?: Date,
    new: boolean,
}
