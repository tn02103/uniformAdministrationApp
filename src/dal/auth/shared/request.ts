import { AuthenticationExceptionData } from "@/errors/Authentication";
import { ReadonlyHeaders } from "next/dist/server/web/spec-extension/adapters/headers";
import { cookies, headers } from "next/headers";
import { userAgent } from "next/server";

export type UserAgent = ReturnType<typeof userAgent>;

export const getIPAddress = (headers: ReadonlyHeaders) => {
    return headers.get('true-client-ip') ?? headers.get('x-forwarded-for') ?? "Unknown IP";
}

/**
 * Binary check whether a request comes from a different client family than the stored user agent.
 * The family is browser name + OS name; versions, device type, model and CPU are ignored
 * (they change with updates or are frozen by the browsers).
 * Counts as changed: a different browser or OS name, a missing browser or OS name on either side,
 * or a stored user agent that cannot be parsed.
 * @param stored - JSON string of the stored user agent (as written by JSON.stringify(userAgent(...)))
 */
export const userAgentFamilyChanged = (stored: string | null | undefined, current: UserAgent): boolean => {
    let storedUA: Partial<UserAgent> | null;
    try {
        storedUA = JSON.parse(stored ?? "null");
    } catch {
        return true;
    }
    const storedBrowser = storedUA?.browser?.name;
    const storedOS = storedUA?.os?.name;
    const currentBrowser = current?.browser?.name;
    const currentOS = current?.os?.name;
    if (!storedBrowser || !storedOS || !currentBrowser || !currentOS) {
        return true;
    }
    return storedBrowser !== currentBrowser || storedOS !== currentOS;
}

export type RequestHeaders = Awaited<ReturnType<typeof headers>>;
export type RequestCookies = Awaited<ReturnType<typeof cookies>>;

/** Who sent the request */
export type ClientInfo = {
    headerList: RequestHeaders;
    ipAddress: string;
    agent: UserAgent;
    /** Audit / exception data of this request. A flow adds organisationId, userId and deviceId once it knows them. */
    logData: AuthenticationExceptionData;
};

/** What every public auth endpoint reads from the request before it starts */
export type RequestContext = ClientInfo & { cookieList: RequestCookies };

export const getClientInfo = async (): Promise<ClientInfo> => {
    const headerList = await headers();
    const ipAddress = getIPAddress(headerList);
    const agent: UserAgent = userAgent({ headers: headerList });
    return { headerList, ipAddress, agent, logData: { ipAddress, userAgent: agent } };
}

export const getRequestContext = async (): Promise<RequestContext> => ({
    ...await getClientInfo(),
    cookieList: await cookies(),
});
