import { AuthenticationExceptionData } from "@/errors/Authentication";
import { Prisma } from "@/prisma/client";
import { ReadonlyRequestCookies } from "next/dist/server/web/spec-extension/adapters/request-cookies";
import { UserAgent } from "../helper";
import { LogDebugLevel } from "../LogDebugLevel.enum";

export const dbRefreshTokenArgs = {
    include: {
        // the nested omit keeps the payload type in line with the global omit (GetPayload does not know it)
        user: {
            include: {
                organisation: true
            },
            omit: { password: true },
        },
        // the device secret hash is needed to verify the refresh request
        device: { omit: { secretHash: false } },
        session: true,
    },
    // the token hash is only used in the where clause; explicit, so the payload type matches the global omit
    omit: { token: true },
} satisfies Prisma.RefreshTokenDefaultArgs;
export type DBRefreshToken = Prisma.RefreshTokenGetPayload<typeof dbRefreshTokenArgs>;

/** Body code of a 409 response: RETRY = parallel refresh inside the grace window, SUPERSEDED = late request of an earlier attempt */
export type RefreshResponseCode = "RETRY" | "SUPERSEDED";

export type RefreshResponse = {
    status: 200 | 400 | 401 | 409 | 429 | 500 | 503;
    message: string;
    code?: RefreshResponseCode;
};

/** Everything known about a refresh request after the token was found and the device check passed */
export type RefreshContext = {
    token: DBRefreshToken;
    agent: UserAgent;
    ipAddress: string;
    cookieList: ReadonlyRequestCookies;
    logData: AuthenticationExceptionData;
    /** X-Idempotency-Key, null for a request without key */
    idempotencyKey: string | null;
    /** X-Refresh-Attempt, null for a request without key */
    attempt: number | null;
    /** database time at the start of the request */
    now: Date;
};

/** A refused refresh: `details` goes to the audit log with `debugLevel`, the client only gets `response` */
export type RefreshRefusal = {
    response: RefreshResponse;
    debugLevel: LogDebugLevel;
    details: string;
};

export const unauthorized = (debugLevel: LogDebugLevel, details: string): RefreshRefusal => ({
    response: { status: 401, message: "Authentication failed" },
    debugLevel,
    details,
});
