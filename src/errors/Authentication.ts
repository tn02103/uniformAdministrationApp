import { UserAgent } from "@/dal/auth/shared/request";
import { LogDebugLevel } from "@/dal/auth/shared/LogDebugLevel.enum";

/** Failure types an AuthenticationException carries; the login actions pass them on to the client as `exceptionType` */
export type ExceptionType = "AuthenticationFailed" | "User Blocked" | "UnknownError" | "TooManyRequests";
export type AuthenticationExceptionData = {
    ipAddress: string;
    userAgent: UserAgent;
    organisationId?: string;
    userId?: string;
    deviceId?: string;
};

export class AuthenticationException extends Error {
    exceptionType: ExceptionType;
    debugLevel: LogDebugLevel;
    data: AuthenticationExceptionData;
    constructor(message: string, exceptionType: ExceptionType, debugLevel: LogDebugLevel, data: AuthenticationExceptionData) {
        super(message);
        this.exceptionType = exceptionType;
        this.debugLevel = debugLevel;
        this.data = data;
    }
}
