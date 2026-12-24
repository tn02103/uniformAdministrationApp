import { genericSANoDataValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { getIronSession } from "@/lib/ironSession";
import { headers } from "next/headers";
import { userAgent } from "next/server";
import { logSecurityAuditEntry } from "../shared/audit";
import { getIPAddress } from "../shared/request";
import { LogDebugLevel } from "../shared/LogDebugLevel.enum";
import { __unsecuredRevokeAllSessions } from "../data/session";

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

    const { sessionId, deviceId } = await getIronSession();
    if (!sessionId) {
        throw new Error("Current session has no session id");
    }

    const headerList = await headers();
    const ipAddress = getIPAddress(headerList);
    const agent = userAgent({ headers: headerList });

    const { sessionCount, refreshTokenCount } = await __unsecuredRevokeAllSessions(
        user.id,
        user.organisationId,
        "LOGOUT_OTHER_DEVICES",
        undefined,
        sessionId,
    );

    await logSecurityAuditEntry({
        action: "LOGOUT_OTHER_DEVICES",
        debugLevel: LogDebugLevel.INFO,
        userId: user.id,
        organisationId: user.organisationId,
        deviceId,
        success: true,
        ipAddress,
        userAgent: agent,
        details: `User logged out on all other devices: ${sessionCount} sessions ended, ${refreshTokenCount} refresh tokens revoked`,
    });
};
