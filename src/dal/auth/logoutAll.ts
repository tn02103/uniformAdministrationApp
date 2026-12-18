import { genericSANoDataValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { getIronSession } from "@/lib/ironSession";
import { cookies, headers } from "next/headers";
import { userAgent } from "next/server";
import { AuthConfig } from "./config";
import { getIPAddress, logSecurityAuditEntry } from "./helper";
import { LogDebugLevel } from "./LogDebugLeve.enum";
import { __unsecuredRevokeAllSessions } from "./revokeAllSessions";

/**
 * Logs the current user out on all devices.
 *
 * Ends every session of the user and revokes all active refresh tokens, so no
 * other device can refresh its access token anymore. Then destroys the caller's
 * own iron-session and deletes the refresh token cookie, which logs the caller
 * out immediately. Writes a security audit entry.
 *
 * Other devices keep their current access token until it expires (at most
 * `AuthConfig.accessToken.age`).
 */
export const logoutAll = async (): Promise<void> => {
    const [user] = await genericSANoDataValidator(AuthRole.user);

    const headerList = await headers();
    const ipAddress = getIPAddress(headerList);
    const agent = userAgent({ headers: headerList });

    const session = await getIronSession();
    const deviceId = session.deviceId;

    const { sessionCount, refreshTokenCount } = await __unsecuredRevokeAllSessions(user.id, user.organisationId);

    await logSecurityAuditEntry({
        action: "LOGOUT_ALL_DEVICES",
        debugLevel: LogDebugLevel.INFO,
        userId: user.id,
        organisationId: user.organisationId,
        deviceId,
        success: true,
        ipAddress,
        userAgent: agent,
        details: `User logged out on all devices: ${sessionCount} sessions ended, ${refreshTokenCount} refresh tokens revoked`,
    });

    await session.destroy();
    const cookieList = await cookies();
    cookieList.delete({ name: AuthConfig.refreshTokenCookie, path: '/api/auth/refresh' });
};
