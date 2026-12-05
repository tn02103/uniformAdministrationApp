import { handleAnonymizeCronRequest } from "@/dal/cron/anonymize";

// Evaluated on every request: never prerendered or cached.
export const dynamic = "force-dynamic";

/**
 * Daily job: anonymizes resigned cadets after the waiting period of their organisation (anonymizationMode AFTER_DAYS).
 * Requires `Authorization: Bearer <CRON_SECRET>`. Only POST is exported, so GET and all other methods get 405.
 */
export async function POST(request: Request) {
    return handleAnonymizeCronRequest(request);
}
