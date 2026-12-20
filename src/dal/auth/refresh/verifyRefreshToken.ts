import { AuthenticationException, AuthenticationExceptionData } from "@/errors/Authentication";
import { prisma } from "@/lib/db";
import crypto from "crypto";
import { isValid } from "date-fns";
import dayjs from "dayjs";
import { ReadonlyRequestCookies } from "next/dist/server/web/spec-extension/adapters/request-cookies";
import { DBRefreshToken } from "./refreshAccessToken";
import { deviceSecretMatches, DeviceIdsCookieAccount, UserAgent, userAgentFamilyChanged } from "../helper";
import { AuthConfig } from "../config";
import { sha256Hex } from "../helper.tokens";
import { LogDebugLevel } from "../LogDebugLeve.enum";
import { handleRefreshTokenReuse } from "./handleReuse";

type verificationsProp = {
    dbToken: DBRefreshToken;
    agent: UserAgent;
    ipAddress: string;
    sendToken: string;
    cookieList: ReadonlyRequestCookies;
    account: DeviceIdsCookieAccount;
    logData: AuthenticationExceptionData;
}
/**
 * Verifies a refresh request. Throws an AuthenticationException if the refresh is not allowed.
 *
 * The session lifetime is fixed at login (#509): a refresh is refused once the session reached its absoluteEOL
 * or the refresh token expired (the session was idle longer than its idle timeout).
 * An inactive session (not used for AuthConfig.session.inactive.cutoffMinutes) is only refreshed if at least
 * AuthConfig.session.inactive.minRemainingMinutes of its absolute lifetime remain.
 * A pending forced password change (`changePasswordOnLogin`) does NOT block the refresh: it is enforced by genericSAValidator.
 * A refresh from a different client family (browser name or OS name differ from the login, see userAgentFamilyChanged)
 * ends the session: all cookies matched, so they were most likely copied to another client.
 */
export const verifyRefreshToken = async (props: verificationsProp): Promise<void> => {
    const { agent, ipAddress, sendToken, dbToken, account, logData } = props;
    const sendTokenHash = sha256Hex(sendToken);
    const dbHashBuffer = Buffer.from(dbToken.token, 'utf8');
    const sendHashBuffer = Buffer.from(sendTokenHash, 'utf8');
    const hashesMatch =
        dbHashBuffer.length === sendHashBuffer.length &&
        crypto.timingSafeEqual(dbHashBuffer, sendHashBuffer);
    if (!hashesMatch) {
        throw new AuthenticationException("Refresh token hash does not match", "AuthenticationFailed", LogDebugLevel.WARNING, logData);
    }
    if (dbToken.usedAt || dbToken.status === "rotated") {
        await handleRefreshTokenReuse({
            token: dbToken,
            ipAddress,
            agent,
            logData,
        });
    }
    // ##### SESSION REVOKED / EXPIRED (INFO) ####
    // checked before the token status: a token revoked together with its session (logout, logout-all, lockout) is a normal revocation
    if (!dbToken.session.valid) {
        throw new AuthenticationException("Session has been revoked", "AuthenticationFailed", LogDebugLevel.INFO, logData);
    }
    if (dbToken.status === 'revoked') {
        throw new AuthenticationException("Refresh token has been revoked", "AuthenticationFailed", LogDebugLevel.CRITICAL, logData);
    }
    if (!isValid(dbToken.endOfLife) || !isValid(dbToken.session.absoluteEOL)) {
        throw new AuthenticationException("Refresh token or session end of life is invalid", "AuthenticationFailed", LogDebugLevel.WARNING, logData);
    }
    if (dayjs(dbToken.session.absoluteEOL).isBefore()) {
        throw new AuthenticationException(
            `Session expired (absolute): the session reached its absolute end of life ${dayjs().diff(dbToken.session.absoluteEOL, 'seconds')} seconds ago`,
            "AuthenticationFailed",
            LogDebugLevel.INFO,
            logData
        );
    }
    if (dayjs(dbToken.endOfLife).isBefore()) {
        throw new AuthenticationException(
            `Session expired (idle): the refresh token expired ${dayjs().diff(dbToken.endOfLife, 'seconds')} seconds ago`,
            "AuthenticationFailed",
            LogDebugLevel.INFO,
            logData
        );
    }
    // An inactive session needs enough remaining lifetime, otherwise it would expire shortly after the user started working.
    // Only the absolute end of life can be close: the new refresh token gets the full idle window.
    const { cutoffMinutes, minRemainingMinutes } = AuthConfig.session.inactive;
    const isInactive = dayjs(dbToken.session.lastUsedAt).add(cutoffMinutes, "minutes").isBefore();
    if (isInactive && dayjs().add(minRemainingMinutes, "minutes").isAfter(dbToken.session.absoluteEOL)) {
        throw new AuthenticationException(
            `Session expired (inactive): only ${dayjs(dbToken.session.absoluteEOL).diff(dayjs(), 'minutes')} minutes of the absolute lifetime remain, `
            + `an inactive session needs at least ${minRemainingMinutes} minutes. Reauthentication required`,
            "AuthenticationFailed",
            LogDebugLevel.INFO,
            logData
        );
    }

    if (!dbToken.user.active) {
        throw new AuthenticationException("User is not active", "AuthenticationFailed", LogDebugLevel.WARNING, logData);
    }
    if (dbToken.user.failedLoginCount > 5) {
        throw new AuthenticationException("User has to many failed login attempts", "AuthenticationFailed", LogDebugLevel.WARNING, logData);
    }
    if (dbToken.user.recDelete) {
        throw new AuthenticationException("User is deleted", "AuthenticationFailed", LogDebugLevel.WARNING, logData);
    }

    // ##### VALIDATE DEVICE FROM DB ####
    // A device is bound to (browser, user): deviceId, userId and device secret must all match
    if (account.userId !== dbToken.userId
        || dbToken.device.userId !== dbToken.userId
        || !dbToken.device.valid
        || !deviceSecretMatches(account.deviceSecret, dbToken.device.secretHash)) {
        throw new AuthenticationException(
            "Device validation failed. The device of the account cookie does not match the device of the refresh token",
            "AuthenticationFailed",
            LogDebugLevel.WARNING,
            logData
        );
    }
    if (account.organisationId !== dbToken.user.organisationId) {
        throw new AuthenticationException(
            "Organisation ID mismatch. The last used organisation Id in the account cookie does not match the user's organisation Id",
            "AuthenticationFailed",
            LogDebugLevel.WARNING,
            logData
        );
    }

    // ##### VALIDATE CLIENT FAMILY ####
    // compared with the user agent of the login (Session.userAgent), never with the last used one: no step-by-step drift
    if (userAgentFamilyChanged(dbToken.session.userAgent, agent)) {
        await endSession(dbToken.sessionId);
        throw new AuthenticationException(
            "Client family changed: browser or OS name differ from the login of this session. Session ended",
            "AuthenticationFailed",
            LogDebugLevel.WARNING,
            logData
        );
    }
}

/** Ends the session and revokes its active refresh tokens. The device and other sessions are not affected. */
const endSession = (sessionId: string) => prisma.$transaction([
    prisma.refreshToken.updateMany({
        where: { sessionId, status: "active" },
        data: { status: "revoked" },
    }),
    prisma.session.update({
        where: { id: sessionId },
        data: { valid: false },
    }),
]);
