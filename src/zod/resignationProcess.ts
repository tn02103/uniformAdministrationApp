import { z } from "zod";

export const createResignationProcessSchema = z.object({
    cadetId: z.uuid("pleaseSelect"),
    resignationProcessTemplateId: z.uuid("pleaseSelect"),
    inspectorComment: z.string().optional(),
    preCheckedItemIds: z.array(z.uuid()).optional(),
    finished: z.boolean().optional(),
    selectedUniformIds: z.array(z.uuid()).optional(),
    selectedMaterialIds: z.array(z.uuid()).optional(),
});
export type CreateResignationProcessInput = z.infer<typeof createResignationProcessSchema>;

export const returnCadetDirectlySchema = z.object({
    cadetId: z.uuid(),
    selectedUniformIds: z.array(z.uuid()).optional(),
    selectedMaterialIds: z.array(z.uuid()).optional(),
});
export type ReturnCadetDirectlyInput = z.infer<typeof returnCadetDirectlySchema>;

export const completeChecklistItemSchema = z.object({
    resignationProcessId: z.uuid(),
    /** id of the process's own checklist item (ResignationChecklistItem.id), not the template id */
    checklistItemId: z.uuid(),
    completed: z.boolean(),
});
export type CompleteChecklistItemInput = z.infer<typeof completeChecklistItemSchema>;

export const completeChecklistSchema = z.object({
    resignationProcessId: z.uuid(),
});
export type CompleteChecklistInput = z.infer<typeof completeChecklistSchema>;

export const cancelResignationProcessSchema = z.object({
    resignationProcessId: z.uuid(),
});
export type CancelResignationProcessInput = z.infer<typeof cancelResignationProcessSchema>;

export const resignationProcessModalFormSchema = z.object({
    templateId: z.uuid(),
    items: z.record(z.uuid(), z.boolean()),
    uniformItems: z.record(z.uuid(), z.boolean()),
    materialItems: z.record(z.uuid(), z.boolean()),
    notes: z.string().optional(),
});
export type ResignationProcessModalFormType = z.infer<typeof resignationProcessModalFormSchema>;

export const createResignationProcessTemplateSchema = z.object({
    name: z.string("string.required").min(1, "string.required").max(100, "string.maxLength;value:100"),
    defaultProcess: z.boolean().optional(),
});
export type CreateResignationProcessTemplateInput = z.infer<typeof createResignationProcessTemplateSchema>;

export const updateResignationProcessTemplateSchema = z.object({
    id: z.uuid(),
    name: z.string("string.required").min(1, "string.required").max(100, "string.maxLength;value:100").optional(),
    defaultProcess: z.boolean().optional(),
});
export type UpdateResignationProcessTemplateInput = z.infer<typeof updateResignationProcessTemplateSchema>;

export const deleteResignationProcessTemplateSchema = z.object({
    id: z.uuid(),
});
export type DeleteResignationProcessTemplateInput = z.infer<typeof deleteResignationProcessTemplateSchema>;

export const createReturnChecklistTemplateSchema = z.object({
    resignationProcessTemplateId: z.uuid(),
    label: z.string("string.required").min(1, "string.required").max(100, "string.maxLength;value:100"),
});
export type CreateReturnChecklistTemplateInput = z.infer<typeof createReturnChecklistTemplateSchema>;

export const updateReturnChecklistTemplateSchema = z.object({
    id: z.uuid(),
    label: z.string("string.required").min(1, "string.required").max(100, "string.maxLength;value:100"),
});
export type UpdateReturnChecklistTemplateInput = z.infer<typeof updateReturnChecklistTemplateSchema>;

export const deleteReturnChecklistTemplateSchema = z.object({
    id: z.uuid(),
});
export type DeleteReturnChecklistTemplateInput = z.infer<typeof deleteReturnChecklistTemplateSchema>;

export const changeReturnChecklistTemplateSortOrderSchema = z.object({
    checklistItemId: z.uuid(),
    newPosition: z.number().int().min(0),
});
export type ChangeReturnChecklistTemplateSortOrderInput = z.infer<typeof changeReturnChecklistTemplateSortOrderSchema>;

export const resignationProcessTemplateNameSchema = createResignationProcessTemplateSchema.pick({ name: true });
export type ResignationProcessTemplateNameInput = z.infer<typeof resignationProcessTemplateNameSchema>;
