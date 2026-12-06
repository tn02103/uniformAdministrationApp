import { __unsecuredRunScheduledAnonymization } from "@/dal/cadet/anonymization/scheduledAnonymization";
import { NextResponse } from "next/server";
import { authorizeCronRequest } from "./authorization";

const noStore = { "Cache-Control": "no-store" };

/**
 * Handles POST /api/cron/anonymize, called once a day by the Kubernetes CronJob of the Helm chart.
 * The route is public, so the request is authorized with CRON_SECRET before anything else happens.
 * Responses carry counts only, never names or ids.
 *
 *   200 run finished without errors
 *   401 missing or wrong secret
 *   409 another run is still in progress
 *   500 the run finished, but some cadets or organisations failed (see the logs), or the run itself failed
 *   503 CRON_SECRET is not configured: the route is disabled
 *
 * Internal function of the cron route. Never export it from an index.ts.
 */
export const handleAnonymizeCronRequest = async (request: Request): Promise<Response> => {
    const authorization = authorizeCronRequest(request.headers.get("authorization"));
    if (authorization === "not-configured") {
        console.error("Scheduled anonymization: CRON_SECRET is missing or too short, the cron route is disabled");
        return NextResponse.json({ status: "disabled" }, { status: 503, headers: noStore });
    }
    if (authorization === "unauthorized") {
        return NextResponse.json({ status: "unauthorized" }, { status: 401, headers: noStore });
    }

    try {
        const result = await __unsecuredRunScheduledAnonymization();
        if (!result) {
            return NextResponse.json({ status: "already-running" }, { status: 409, headers: noStore });
        }
        const failed = result.failedCadets > 0 || result.failedOrganisations > 0;
        console.info("Scheduled anonymization finished", result);
        return NextResponse.json(
            { status: failed ? "partially-failed" : "ok", ...result },
            { status: failed ? 500 : 200, headers: noStore },
        );
    } catch (error) {
        console.error("Scheduled anonymization failed", error);
        return NextResponse.json({ status: "failed" }, { status: 500, headers: noStore });
    }
};
