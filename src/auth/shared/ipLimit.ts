import type { SecurityAction } from "../data/auditLog";
import type { UserAgent } from "./request";
import { LogDebugLevel } from "./LogDebugLevel.enum";
import { createRateLimiter, isLimitReached, RateLimiterRes } from "./rateLimiter";
// the module itself, not the data index: limits must stay loadable without next/headers (E2E helpers in plain Node)
import * as AuditLogs from "../data/auditLog";

type IpLimitOptions<Reason extends string> = {
    /** Unique name of the limiter, see `createRateLimiter` */
    keyPrefix: string;
    /** Points an IP may consume per window */
    points: number;
    /** Window in seconds */
    duration: number;
    /** Audit action and details of the entry written when the limit is reached */
    action: SecurityAction;
    limitReachedDetails: string;
    /** Points each kind of failed request costs */
    penalties: Record<Reason, number>;
};

export type IpLimit<Reason extends string = string> = {
    /** true if the IP has no points left. Does not consume points. */
    isReached: (ipAddress: string) => Promise<boolean>;
    /** Consumes the penalty of `reason` for a failed request. Writes one audit entry when the limit is reached. */
    consume: (ipAddress: string, reason: Reason, userAgent: UserAgent, deviceId?: string) => Promise<void>;
    readonly penalties: Readonly<Record<Reason, number>>;
};

/**
 * IP limit of a public auth endpoint (#510): failed requests consume points, and a blocked IP is answered with
 * TooManyRequests before anything else runs. The audit entry is written once per window, by the request that
 * reaches or crosses the limit, not by every blocked request.
 */
export const createIpLimit = <Reason extends string>(
    { keyPrefix, points, duration, action, limitReachedDetails, penalties }: IpLimitOptions<Reason>,
): IpLimit<Reason> => {
    const limiter = createRateLimiter({ keyPrefix, points, duration });

    return {
        penalties,
        isReached: (ipAddress) => isLimitReached(limiter, ipAddress),
        consume: async (ipAddress, reason, userAgent, deviceId) => {
            const penalty = penalties[reason];
            const logLimitReached = () => AuditLogs.logSecurityEntry({
                success: false,
                debugLevel: LogDebugLevel.WARNING,
                ipAddress,
                details: limitReachedDetails,
                action,
                userAgent,
                deviceId,
            });
            try {
                const limit = await limiter.consume(ipAddress, penalty);
                if (limit.remainingPoints <= 0) {
                    await logLimitReached();
                }
            } catch (e) {
                if (!(e instanceof RateLimiterRes)) {
                    console.error(`IP limit ${keyPrefix}: failed to count the request`, e);
                    return;
                }
                // rejected: the limit is exceeded. Only the request that crossed it logs.
                if (e.consumedPoints - penalty < points) {
                    await logLimitReached();
                }
            }
        },
    };
};
