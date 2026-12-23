import { AuthenticationExceptionData } from "@/errors/Authentication";
import { cookies, headers } from "next/headers";
import { userAgent } from "next/server";
import { getIPAddress, UserAgent } from "./helper";

export type RequestHeaders = Awaited<ReturnType<typeof headers>>;
export type RequestCookies = Awaited<ReturnType<typeof cookies>>;

/** What every public auth endpoint reads from the request before it starts */
export type RequestContext = {
    headerList: RequestHeaders;
    cookieList: RequestCookies;
    ipAddress: string;
    agent: UserAgent;
    /** Audit / exception data of this request. A flow adds organisationId, userId and deviceId once it knows them. */
    logData: AuthenticationExceptionData;
};

export const getRequestContext = async (): Promise<RequestContext> => {
    const headerList = await headers();
    const cookieList = await cookies();
    const ipAddress = getIPAddress(headerList);
    const agent: UserAgent = userAgent({ headers: headerList });
    return {
        headerList,
        cookieList,
        ipAddress,
        agent,
        logData: { ipAddress, userAgent: agent },
    };
}
