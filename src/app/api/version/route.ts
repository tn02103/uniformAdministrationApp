import packageInfo from "@/../package.json";
import { NextResponse } from "next/server";

// Read at request time: the same image runs as Beta and Pro, and the chart sets APP_VERSION to the image tag.
export const dynamic = "force-dynamic";

export async function GET() {
    return NextResponse.json({ version: process.env.APP_VERSION || packageInfo.version });
}
