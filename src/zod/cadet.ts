import { z } from "zod";

export const anonymizeCadetSchema = z.object({
    cadetId: z.uuid(),
});
export type AnonymizeCadetInput = z.infer<typeof anonymizeCadetSchema>;
