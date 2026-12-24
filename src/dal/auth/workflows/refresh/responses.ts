import { AuthenticationExceptionData } from "@/errors/Authentication";
import { Prisma } from "@/prisma/client";
import { ReadonlyRequestCookies } from "next/dist/server/web/spec-extension/adapters/request-cookies";
import { UserAgent } from "../../shared/request";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";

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

/** 401: the client logs out. Also ends the access token of this browser (see `refuse`). */
export const unauthorized = (debugLevel: LogDebugLevel, details: string): RefreshRefusal => ({
    response: { status: 401, message: "Authentication failed" },
    debugLevel,
    details,
});

/** 409 RETRY: a parallel refresh is running, the client retries after `graceRetryDelayMs` with the newer cookie */
export const retryRefusal = (details: string): RefreshRefusal => ({
    response: { status: 409, message: "Refresh already in progress. Retry.", code: "RETRY" },
    debugLevel: LogDebugLevel.INFO,
    details,
});

/** 409 SUPERSEDED: late request of an earlier attempt, a later attempt with the same key already succeeded */
export const supersededRefusal = (details: string): RefreshRefusal => ({
    response: { status: 409, message: "A later attempt with this key already succeeded.", code: "SUPERSEDED" },
    debugLevel: LogDebugLevel.INFO,
    details,
});

/** 503: a concurrent change could not be resolved, the client retries with the same key */
export const serviceUnavailable = (details: string): RefreshRefusal => ({
    response: { status: 503, message: "Service temporarily unavailable. Try again." },
    debugLevel: LogDebugLevel.WARNING,
    details,
});
