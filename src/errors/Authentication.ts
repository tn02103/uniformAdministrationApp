import { UserAgent } from "@/dal/auth/helper";
import { LogDebugLevel } from "@/dal/auth/LogDebugLevel.enum";

export type ExceptionType = "AuthenticationFailed" | "User Blocked" | "UnknownError" | "TwoFactorRequired" | "TooManyRequests" | "RefreshTokenReuseDetected" | "NetworkRetry";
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
