import { DbTransactionClient, prisma } from "@/lib/db";
import { sendNewLoginEmail } from "@/lib/email/newLoginEmail";
import { ReadonlyRequestCookies } from "next/dist/server/web/spec-extension/adapters/request-cookies";
import { issueAccessToken } from "../../data/accessToken";
import { createDevice, setDeviceAccountCookie, updateDeviceOnLogin } from "../../data/device";
import { calculateRefreshTokenEOL, createRefreshToken, setRefreshTokenCookie } from "../../data/refreshToken";
import { calculateSessionAbsoluteEOL, createSession, endSessions } from "../../data/session";
import { recordSuccessfulLogin } from "../../data/user";
import { logSecurityAuditEntry } from "../../shared/audit";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { toLogData, UserLoginData } from "./loginHelpers";

type CompleteLoginProps = {
    userLoginData: UserLoginData;
    cookieList: ReadonlyRequestCookies;
    mfaMethod: null | "email" | "totp";
    /**
     * Runs first inside the login transaction (MFA step: consume the challenge, store the TOTP step).
     * Throwing rolls back the whole login.
     */
    inTransaction?: (client: DbTransactionClient) => Promise<void>;
}
/**
 * Completes a login after all factors were verified.
 * One DB transaction: reset failure counter, create or update the device, end earlier sessions of the device,
 * create a new session with its fixed lifetime (#509), create the refresh token.
 * Cookies and the access token are only set after the commit.
 * A login that creates a new device sends the "new login" email.
 */
export const completeLogin = async ({ userLoginData, cookieList, mfaMethod, inTransaction }: CompleteLoginProps): Promise<void> => {
    const { user, organisation, ipAddress, agent, account: knownAccount } = userLoginData;
    const now = new Date();
    const mfaUsed = mfaMethod !== null;
    const absoluteEOL = calculateSessionAbsoluteEOL({ mfaUsed, role: user.role, now });
    const refreshTokenEOL = calculateRefreshTokenEOL({ mfaUsed, absoluteEOL }, now);
    const isNewDevice = !knownAccount;

    const { account, sessionId, refreshToken } = await prisma.$transaction(async (tx) => {
        await inTransaction?.(tx);
        await recordSuccessfulLogin(tx, user.id, now);

        const deviceData = { userId: user.id, organisationId: organisation.id, userAgent: agent, ipAddress, mfaMethod };
        const account = knownAccount
            ? await updateDeviceOnLogin(tx, knownAccount, deviceData)
            : await createDevice(tx, deviceData);
        const { deviceId } = account;

        // every login creates a new session: earlier sessions of the same device (browser + user) are ended
        await endSessions(tx, { userId: user.id, deviceId }, "NEW_LOGIN");
        const { id: sessionId } = await createSession(tx, { userId: user.id, deviceId, mfaUsed, absoluteEOL, userAgent: agent, ipAddress, now });
        const refreshToken = await createRefreshToken(tx, { userId: user.id, deviceId, sessionId, ipAddress, endOfLife: refreshTokenEOL });
        return { account, sessionId, refreshToken };
    }, { timeout: 10000 });

    // ##### AFTER COMMIT: COOKIES #####
    setDeviceAccountCookie({ cookieList, accountCookie: userLoginData.accountCookie, account });
    setRefreshTokenCookie(cookieList, refreshToken, refreshTokenEOL);
    await issueAccessToken({ user, organisation, sessionId, deviceId: account.deviceId });

    await logSecurityAuditEntry({
        ...toLogData(userLoginData),
        deviceId: account.deviceId,
        success: true,
        details: `Successful login (mfa: ${mfaMethod ?? "none"}, new device: ${isNewDevice ? "yes" : "no"})`
            + (userLoginData.clientFamilyChanged ? ". Device cookie of a known device used from a different browser or OS: new device created" : ""),
        action: "LOGIN_ATTEMPT",
        debugLevel: userLoginData.clientFamilyChanged ? LogDebugLevel.WARNING : LogDebugLevel.SUCCESS,
    });

    if (isNewDevice) {
        await sendNewLoginEmail({ userId: user.id, loginAt: now, agent });
    }
};
