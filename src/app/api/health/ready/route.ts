import { __unsecuredCheckDatabase } from "@/dal/health/check";
import { NextResponse } from "next/server";

// Evaluated on every request: never prerendered, so `next build` needs no database.
export const dynamic = "force-dynamic";

/**
 * Readiness probe: 200 only if the database answers. Without a database the pod is taken out of the Service,
 * but not restarted (the liveness probe uses /api/version). Public, so the response carries no error details.
 */
export async function GET() {
    try {
        await __unsecuredCheckDatabase();
        return NextResponse.json({ status: "ready" }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
        console.error("Readiness check failed:", error);
        return NextResponse.json({ status: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
}
