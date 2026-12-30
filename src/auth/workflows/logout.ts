import { genericSANoDataValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { LogDebugLevel } from "../shared/LogDebugLevel.enum";
import { getClientInfo, getRequestContext } from "../shared/request";
import { AccessTokens, AuditLogs, Db, RefreshTokens, Sessions } from "../data";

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
        const { user, sessionId, deviceId } = await AccessTokens.read();
        await AccessTokens.destroy();

        const { cookieList, logData } = await getRequestContext();
        RefreshTokens.clearCookie(cookieList);

        if (!user || !sessionId) {
            return;
        }
        const { sessionCount } = await Db.transaction((tx) => Sessions.end(tx, { sessionId }, "LOGOUT"));
        if (sessionCount > 0) {
            await AuditLogs.logSecurityEntry({
                action: "LOGOUT",
                success: true,
                debugLevel: LogDebugLevel.SUCCESS,
                ...logData,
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

/**
 * Deletes the auth cookies of a session that has already ended (stale cookie), so the server action that noticed it can
 * redirect straight to the login page.
 *
 * @returns false if the cookies cannot be changed: only server actions and route handlers can do that, not the rendering
 *   of a Server Component. The caller then redirects to `/api/auth/end-session`.
 */
export const clearStaleAuthCookies = async (): Promise<boolean> => {
    try {
        await AccessTokens.destroy();
        const { cookieList } = await getRequestContext();
        RefreshTokens.clearCookie(cookieList);
        return true;
    } catch {
        return false;
    }
};

/**
 * Logs the current user out on all other devices.
 *
 * Ends every session of the user except the current one and revokes their
 * active refresh tokens, so no other device can refresh its access token
 * anymore. The current session stays logged in. Writes a security audit entry.
 *
 * Other devices keep their current access token until it expires (at most
 * `AuthConfig.accessToken.age`).
 *
 * @throws {Error} If the current session has no session id (it would not be possible to keep it).
 */
export const userLogoutOtherDevices = async (): Promise<void> => {
    const [user] = await genericSANoDataValidator(AuthRole.user);

    const { sessionId, deviceId } = await AccessTokens.read();
    if (!sessionId) {
        throw new Error("Current session has no session id");
    }

    const { logData } = await getClientInfo();

    const { sessionCount, refreshTokenCount } = await Db.transaction((tx) => Sessions.end(
        tx,
        { userId: user.id, organisationId: user.organisationId, exceptSessionId: sessionId },
        "LOGOUT_OTHER_DEVICES",
    ));

    await AuditLogs.logSecurityEntry({
        action: "LOGOUT_OTHER_DEVICES",
        debugLevel: LogDebugLevel.INFO,
        userId: user.id,
        organisationId: user.organisationId,
        deviceId,
        success: true,
        ...logData,
        details: `User logged out on all other devices: ${sessionCount} sessions ended, ${refreshTokenCount} refresh tokens revoked`,
    });
};
