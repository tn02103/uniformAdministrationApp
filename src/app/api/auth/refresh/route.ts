import { refreshAccessToken } from "@/dal/auth/workflows/refresh/refreshAccessToken";
import { NextResponse } from "next/server";

export const POST = async () => {
    return refreshAccessToken().then((response) => {
        // 409 carries the code RETRY or SUPERSEDED, the client reacts on it (#494)
        return NextResponse.json({ message: response.message, code: response.code }, { status: response.status });
    }).catch((error) => {
        console.error("Error refreshing token:", error);
        return NextResponse.json({ message: "Unknown error occurred" }, { status: 500 });
    });
}