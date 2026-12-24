import { AuthenticationException, ExceptionType } from "@/errors/Authentication";
import { cookies } from "next/headers";
import { setTimeout } from "timers/promises";
import { logSecurityAuditEntry, SecurityActionTypes } from "../../shared/audit";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { getRequestContext, RequestContext } from "../../shared/request";
import { ChallengeClosedException, deleteChallengeCookie } from "../../data/loginChallenge";
import { loginIpLimit } from "../../shared/limits";

/** A failed login action as the client sees it */
export type LoginFailure = {
    exceptionType: ExceptionType;
    /** The challenge is gone: the user has to restart the login with the password */
    restartLogin?: true;
};

type RunLoginActionOptions<TResult> = {
    /** Audit action of the entry written for a failure */
    action: SecurityActionTypes;
    /** Random delay of 0–100 ms before anything runs, against timing analysis */
    timingDelay?: boolean;
    /** Runs for every AuthenticationException, before the audit entry */
    onAuthenticationFailure?: (e: AuthenticationException) => Promise<void>;
    /** Builds the action's return value for a failure */
    toResult: (failure: LoginFailure) => TResult;
};

/**
 * Frame of the public login actions (password step, MFA step, email resend):
 * 1. optional random delay, read the request (`getRequestContext`)
 * 2. IP limit reached → TooManyRequests
 * 3. run the action
 *
 * An AuthenticationException thrown by the action becomes a failure result: one audit entry with its message and
 * level (not for TooManyRequests: limits log once when they are reached). A ChallengeClosedException also deletes
 * the challenge cookie and asks the client to restart the login. Any other error is logged and answered UnknownError.
 */
export const runLoginAction = async <TResult>(
    { action, timingDelay, onAuthenticationFailure, toResult }: RunLoginActionOptions<TResult>,
    run: (ctx: RequestContext) => Promise<TResult>,
): Promise<TResult> => {
    const cookieList = await cookies();
    try {
        if (timingDelay) {
            await setTimeout(Math.random() * 100);
        }
        const ctx = await getRequestContext();
        if (await loginIpLimit.isReached(ctx.ipAddress)) {
            throw new AuthenticationException("Too many requests from this IP address", "TooManyRequests", LogDebugLevel.WARNING, ctx.logData);
        }
        return await run(ctx);
    } catch (e) {
        if (!(e instanceof AuthenticationException)) {
            console.error(`Uncaught error in the login action ${action}:`, e);
            return toResult({ exceptionType: "UnknownError" });
        }

        await onAuthenticationFailure?.(e);
        if (e.exceptionType !== "TooManyRequests") {
            await logSecurityAuditEntry({
                ...e.data,
                success: false,
                debugLevel: e.debugLevel,
                action,
                details: e.message,
            });
        }

        if (e instanceof ChallengeClosedException) {
            deleteChallengeCookie(cookieList);
            return toResult({ exceptionType: e.exceptionType, restartLogin: true });
        }
        return toResult({ exceptionType: e.exceptionType });
    }
}
