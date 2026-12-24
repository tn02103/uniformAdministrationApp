import { logSecurityAuditEntry, SecurityActionTypes } from "./audit";
import { UserAgent } from "./request";
import { LogDebugLevel } from "./LogDebugLevel.enum";
import { createRateLimiter, isLimitReached, RateLimiterRes } from "./rateLimiter";

type IpLimitOptions = {
    /** Unique name of the limiter, see `createRateLimiter` */
    keyPrefix: string;
    /** Points an IP may consume per window */
    points: number;
    /** Window in seconds */
    duration: number;
    /** Audit action and details of the entry written when the limit is reached */
    action: SecurityActionTypes;
    limitReachedDetails: string;
};

export type IpLimit = {
    /** true if the IP has no points left. Does not consume points. */
    isReached: (ipAddress: string) => Promise<boolean>;
    /** Consumes `penalty` points for a failed request. Writes one audit entry when the limit is reached. */
    consume: (ipAddress: string, penalty: number, userAgent: UserAgent, deviceId?: string) => Promise<void>;
};

/**
 * IP limit of a public auth endpoint (#510): failed requests consume points, and a blocked IP is answered with
 * TooManyRequests before anything else runs. The audit entry is written once per window, by the request that
 * reaches or crosses the limit, not by every blocked request.
 */
export const createIpLimit = ({ keyPrefix, points, duration, action, limitReachedDetails }: IpLimitOptions): IpLimit => {
    const limiter = createRateLimiter({ keyPrefix, points, duration });

    return {
        isReached: (ipAddress) => isLimitReached(limiter, ipAddress),
        consume: async (ipAddress, penalty, userAgent, deviceId) => {
            const logLimitReached = () => logSecurityAuditEntry({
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
