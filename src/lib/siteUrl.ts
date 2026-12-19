import "server-only";

import { connection } from "next/server";

const DEFAULT_SITE_URL = "http://localhost:3021";

/**
 * Public base URL of the app (e.g. https://uniform.example.org), without trailing slash.
 *
 * Read from the server-only `SITE_URL` env var at request time, so one build can serve
 * several stages. Calling this opts the calling route out of prerendering.
 */
export async function getSiteUrl(): Promise<string> {
    await connection();
    return (process.env.SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, "");
}
