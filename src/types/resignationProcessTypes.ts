import { InternalExtensionArgs } from "@/lib/db";
import { AnonymizationMode, Prisma } from "@/prisma/client";

export const returnChecklistItemTemplateArgs = {
    select: {
        id: true,
        label: true,
        sortOrder: true,
    },
    orderBy: { sortOrder: 'asc' },
} satisfies Prisma.ResignationChecklistItemTemplateFindManyArgs;

export const resignationProcessTemplateWithItemsArgs = {
    select: {
        id: true,
        name: true,
        defaultProcess: true,
        createdAt: true,
        updatedAt: true,
        checklistItemTemplates: returnChecklistItemTemplateArgs,
    },
    orderBy: { name: 'asc' },
} satisfies Prisma.ResignationProcessTemplateFindManyArgs;

export const cadetWithResignationProcessArgs = {
    select: {
        id: true,
        fullname: true,
        status: true,
        resignedAt: true,
        deletedAt: true,
        uniformIssued: {
            where: {
                dateReturned: null,
                uniform: {
                    recdelete: null,
                }
            },
            select: {
                uniform: {
                    select: {
                        id: true,
                        number: true,
                        type: true,
                    },
                },
            },
        },
        materialIssued: {
            where: { dateReturned: null, material: { recdelete: null } },
            select: {
                material: {
                    select: {
                        id: true,
                        typename: true,
                        materialGroup: true,
                    }
                }
            }
        },
        resignationProcess: {
            select: {
                id: true,
                createdAt: true,
                updatedAt: true,
                finishedAt: true,
                inspectorComment: true,
                template: {
                    select: { id: true, name: true },
                },
                checklistItems: {
                    select: {
                        id: true,
                        label: true,
                        sortOrder: true,
                        completedAt: true,
                        completedByUser: true,
                    },
                    orderBy: { sortOrder: 'asc' },
                },
            },
        },
    },
    orderBy: { resignationProcess: { updatedAt: 'desc' } }
} satisfies Prisma.CadetFindManyArgs<InternalExtensionArgs>;



export type ResignationProcessTemplateWithItems = Prisma.ResignationProcessTemplateGetPayload<typeof resignationProcessTemplateWithItemsArgs>;
export type ResignationChecklistItemTemplate = Prisma.ResignationChecklistItemTemplateGetPayload<typeof returnChecklistItemTemplateArgs>;
/** CadetGetPayload does not know the `fullname` result extension from db.ts (it resolves to never), so it is added manually. */
export type CadetWithResignationProcess = Omit<Prisma.CadetGetPayload<typeof cadetWithResignationProcessArgs>, 'fullname'> & {
    fullname: string;
};
export type CadetWithNonNullResignationProcess = Omit<CadetWithResignationProcess, 'resignationProcess'> & {
  resignationProcess: NonNullable<CadetWithResignationProcess['resignationProcess']>;
};
/** Shape returned by getResignationProcessConfig and passed to the CadetDropDown component. */
export type ResignationProcessConfig = {
    resignationProcessEnabled: boolean;
    anonymizationMode: AnonymizationMode;
    /** Days after the exit until a member is anonymized; only used with anonymizationMode AFTER_DAYS. */
    anonymizationDelayDays: number;
    templates: ResignationProcessTemplateWithItems[];
};

/** Nullable config passed to components; null when config was not loaded or load failed. */
export type ResignationConfig = ResignationProcessConfig | null;