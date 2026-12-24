import { getIronSession } from "@/lib/ironSession";
import { logSecurityAuditEntry } from "../shared/audit";
import { LogDebugLevel } from "../shared/LogDebugLevel.enum";
import { getRequestContext } from "../shared/request";
import { clearRefreshTokenCookie } from "../data/refreshToken";
import { __unsecuredEndSession } from "../data/revocation";

/**
 * Logs the user out of this browser: deletes the access token and the refresh token cookie and ends the session
 * of the access token (its active refresh tokens are revoked as LOGOUT). The device stays known, so the next login
 * on this browser reuses it.
 *
 * Also used by /api/auth/end-session for a stale cookie: then the session may already be ended or gone, and no audit
 * entry is written. Never throws: a failure is logged, the cookies are deleted anyway.
 */
export const userLogout = async () => {
    try {
        const session = await getIronSession();
        const { user, sessionId, deviceId } = session;
        session.destroy();

        const { cookieList, ipAddress, agent } = await getRequestContext();
        clearRefreshTokenCookie(cookieList);

        if (!user || !sessionId) {
            return;
        }
        const ended = await __unsecuredEndSession(sessionId, "LOGOUT");
        if (ended) {
            await logSecurityAuditEntry({
                action: "LOGOUT",
                success: true,
                debugLevel: LogDebugLevel.SUCCESS,
                ipAddress,
                userAgent: agent,
                userId: user.id,
                organisationId: user.organisationId,
                deviceId,
                details: "Logout: session ended, its refresh tokens revoked",
            });
        }
    } catch (error) {
        console.error("Error logging out:", error);
    }
};
