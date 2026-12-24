import dayjs from "@/lib/dayjs";
import { prisma } from "@/lib/db";
import { RefreshTokenRevokedReason } from "@/prisma/client";
import { isValid } from "date-fns";
import { DBRefreshToken } from "../../data/refreshToken";
import { endSessions } from "../../data/session";
import { LOCKOUT_THRESHOLD } from "../../data/user";
import { AuthConfig } from "../../shared/config";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { UserAgent, userAgentFamilyChanged } from "../../shared/request";
import { RefreshRefusal, unauthorized } from "./responses";

const endSession = async (token: DBRefreshToken, reason: RefreshTokenRevokedReason, debugLevel: LogDebugLevel, details: string): Promise<RefreshRefusal> => {
    await prisma.$transaction((tx) => endSessions(tx, { sessionId: token.sessionId }, reason));
    return unauthorized(debugLevel, details);
}

type IssuanceGateProps = {
    token: DBRefreshToken;
    agent: UserAgent;
    /** database time of the request */
    now: Date;
};
/**
 * Issuance gate (#494): runs before EVERY new refresh token, the rotation and the re-issue after a lost response.
 * Reuse detection runs before it, so a replay is detected even in an ended session.
 *
 * - Session valid, absolute end of life not passed, inactive rule OK (#509). The idle timeout is the end of life
 *   of the presented token and is checked with the token status.
 *   An inactive session (not used for AuthConfig.session.inactive.cutoffMinutes) is only refreshed if at least
 *   AuthConfig.session.inactive.minRemainingMinutes of its absolute lifetime remain.
 * - User active, not deleted, not locked. A failed login count below the lockout does NOT block the refresh (#512),
 *   neither does a pending forced password change (enforced by genericSAValidator).
 * - Browser / OS family unchanged since the login (compared with Session.userAgent, never with the last used one,
 *   so there is no step-by-step drift): all cookies matched, so they were most likely copied to another client.
 *
 * A failed check ends the session (its active tokens are revoked with the matching reason), except for a session
 * that is already invalid.
 * @returns null if every check passed, otherwise the refusal to log and answer
 */
export const verifyIssuanceGate = async ({ token, agent, now }: IssuanceGateProps): Promise<RefreshRefusal | null> => {
    const { session, user } = token;

    // ##### SESSION #####
    if (!session.valid) {
        return unauthorized(LogDebugLevel.INFO, "Session has been revoked");
    }
    if (!isValid(session.absoluteEOL)) {
        return endSession(token, "SESSION_EXPIRED", LogDebugLevel.WARNING, "Session end of life is invalid");
    }
    if (!dayjs(now).isBefore(session.absoluteEOL)) {
        return endSession(token, "SESSION_EXPIRED", LogDebugLevel.INFO,
            `Session expired (absolute): the session reached its absolute end of life ${dayjs(now).diff(session.absoluteEOL, 'seconds')} seconds ago`
        );
    }
    // An inactive session needs enough remaining lifetime, otherwise it would expire shortly after the user started working.
    // Only the absolute end of life can be close: the new refresh token gets the full idle window.
    const { cutoffMinutes, minRemainingMinutes } = AuthConfig.session.inactive;
    const isInactive = dayjs(session.lastUsedAt).add(cutoffMinutes, "minutes").isBefore(now);
    if (isInactive && dayjs(now).add(minRemainingMinutes, "minutes").isAfter(session.absoluteEOL)) {
        return endSession(token, "SESSION_EXPIRED", LogDebugLevel.INFO,
            `Session expired (inactive): only ${dayjs(session.absoluteEOL).diff(now, 'minutes')} minutes of the absolute lifetime remain, `
            + `an inactive session needs at least ${minRemainingMinutes} minutes. Reauthentication required`
        );
    }

    // ##### USER #####
    if (user.recDelete) {
        return endSession(token, "USER_DEACTIVATED", LogDebugLevel.INFO, "User is deleted");
    }
    if (!user.active) {
        return (user.failedLoginCount >= LOCKOUT_THRESHOLD)
            ? endSession(token, "USER_LOCKED", LogDebugLevel.WARNING, "User was locked during the session")
            : endSession(token, "USER_DEACTIVATED", LogDebugLevel.INFO, "User is deactivated");
    }

    // ##### CLIENT FAMILY #####
    if (userAgentFamilyChanged(session.userAgent, agent)) {
        return endSession(token, "CLIENT_FAMILY_CHANGED", LogDebugLevel.WARNING,
            "Client family changed: browser or OS name differ from the login of this session. Session ended"
        );
    }
    return null;
}
