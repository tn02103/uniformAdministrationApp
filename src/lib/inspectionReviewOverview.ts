import { InspectionReview } from "@/types/deficiencyTypes";

type OverviewCard = {
    title: string;
    /** shown next to the title */
    total?: number;
    rows: {
        label: string;
        value: number;
        /** share of the active members, between 0 and 1 */
        share?: number;
        /** part of the figure above it */
        sub?: true;
    }[];
};

/**
 * The figures of the inspection report as four cards, for a grid with two columns (#739).
 * Used by the side panel, the XLSX and the email, so all three show the same figures.
 * The keys are the labels in `inspection.closed.report.overview`.
 */
export const getInspectionReviewOverview = (review: InspectionReview) => [
    {
        title: 'members',
        total: review.activeCadets,
        rows: [
            {
                label: 'cadetsInspected',
                value: review.cadetsInspected,
                share: review.activeCadets > 0 ? review.cadetsInspected / review.activeCadets : undefined,
            },
            { label: 'deregisteredCadets', value: review.deregisteredCadets },
            { label: 'missingCadets', value: review.missingCadets },
            { label: 'missingTwiceCadets', value: review.missingTwiceCadets, sub: true },
            { label: 'missingThreeTimesCadets', value: review.missingThreeTimesCadets, sub: true },
            { label: 'missingFourTimesCadets', value: review.missingFourTimesCadets, sub: true },
        ],
    },
    {
        title: 'deficiencies',
        rows: [
            { label: 'activeDeficiencies', value: review.activeDeficiencies },
            { label: 'activeCadetDeficiencies', value: review.activeCadetDeficiencies, sub: true },
            { label: 'activeUniformDeficiencies', value: review.activeUniformDeficiencies, sub: true },
            { label: 'newDeficiencies', value: review.newDeficiencies },
            { label: 'resolvedDeficiencies', value: review.resolvedDeficiencies },
            { label: 'cadetsWithOpenDeficiencies', value: review.cadetsWithOpenDeficiencies },
        ],
    },
    {
        title: 'uniform',
        rows: [
            { label: 'incompleteUniformCadets', value: review.incompleteUniformCadets },
            { label: 'reserveItemsIssued', value: review.reserveItemsIssued },
        ],
    },
    {
        title: 'resignations',
        rows: [
            { label: 'resignationsOpenBefore', value: review.resignationsOpenBefore },
            { label: 'resignationsStarted', value: review.resignationsStarted },
            { label: 'resignationsFinished', value: review.resignationsFinished },
            { label: 'resignationsActive', value: review.resignationsActive },
            { label: 'resignationsWithOpenItems', value: review.resignationsWithOpenItems, sub: true },
            { label: 'resignationsAllReturned', value: review.resignationsActive - review.resignationsWithOpenItems, sub: true },
        ],
    },
] as const satisfies OverviewCard[];

/** Value with its share, e.g. "5 (45 %)" */
export const formatOverviewValue = ({ value, share }: { value: number, share?: number }) =>
    share === undefined ? String(value) : `${value} (${Math.round(share * 100)} %)`;
