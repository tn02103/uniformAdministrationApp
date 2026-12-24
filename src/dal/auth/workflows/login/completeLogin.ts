import { prisma, DbTransactionClient } from "@/lib/db";
import { getIronSession } from "@/lib/ironSession";
import { Prisma, Session } from "@/prisma/client";
import { ReadonlyRequestCookies } from "next/dist/server/web/spec-extension/adapters/request-cookies";
import { sendNewLoginEmail } from "@/lib/email/newLoginEmail";
import { logSecurityAuditEntry } from "../../shared/audit";
import { DeviceIdsCookieAccount, setDeviceAccountCookie } from "../../data/device";
import { calculateRefreshTokenEOL, calculateSessionAbsoluteEOL } from "../../data/sessionLifetime";
import { issueNewAccessToken } from "../../data/accessToken";
import { __unsecuredCreateLoginRefreshToken, setRefreshTokenCookie } from "../../data/refreshToken";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { __unsecuredCreateDevice, toLogData, UserLoginData } from "./device";

// ############## POST AUTHENTICATION ##################
type HandleSuccessfulLoginProps = {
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
export const handleSuccessfulLogin = async (props: HandleSuccessfulLoginProps): Promise<void> => {
    const { userLoginData, cookieList, mfaMethod, inTransaction } = props;
    const { user, ipAddress, agent } = userLoginData;
    const now = new Date();
    const mfaUsed = mfaMethod !== null;
    const absoluteEOL = calculateSessionAbsoluteEOL({ mfaUsed, role: user.role, now });
    const refreshTokenEOL = calculateRefreshTokenEOL({ mfaUsed, absoluteEOL }, now);

    const { account, isNewDevice, session, refreshToken } = await prisma.$transaction(async (client) => {
        await inTransaction?.(client);

        await client.user.update({
            where: { id: user.id },
            data: {
                lastLoginAt: now,
                failedLoginCount: 0,
            }
        });

        const { account, isNewDevice } = await upsertDevice(client, userLoginData, mfaMethod);
        const session = await createSession(client, {
            deviceId: account.deviceId,
            userLoginData,
            mfaUsed,
            absoluteEOL,
            now,
        });
        const refreshToken = await __unsecuredCreateLoginRefreshToken(client, {
            userId: user.id,
            deviceId: account.deviceId,
            sessionId: session.id,
            ipAddress,
            endOfLife: refreshTokenEOL,
        });
        return { account, isNewDevice, session, refreshToken };
    }, { timeout: 10000 });

    // ##### AFTER COMMIT: COOKIES #####
    setDeviceAccountCookie({ cookieList, accountCookie: userLoginData.accountCookie, account });
    setRefreshTokenCookie(cookieList, refreshToken, refreshTokenEOL);
    await issueNewAccessToken({
        ironSession: await getIronSession(),
        user,
        organisation: userLoginData.organisation,
        sessionId: session.id,
        deviceId: account.deviceId,
    });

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

/**
 * Updates the validated device, or creates a new one if the device is unknown.
 * @returns the device cookie account to store after the commit, and whether the device was created
 */
const upsertDevice = async (client: DbTransactionClient, userLoginData: UserLoginData, mfaMethod: null | "email" | "totp"): Promise<{ account: DeviceIdsCookieAccount, isNewDevice: boolean }> => {
    const { device, account, user, organisation, agent, ipAddress } = userLoginData;
    if (!device || !account) {
        const created = await __unsecuredCreateDevice(client, {
            userId: user.id,
            organisationId: organisation.id,
            userAgent: agent,
            ipAddress,
            mfaMethod,
        });
        return { account: created.account, isNewDevice: true };
    }

    await client.device.update({
        where: { id: device.id, userId: user.id },
        data: {
            lastIpAddress: ipAddress,
            lastUsedAt: new Date(),
            userAgent: JSON.stringify(agent),
            lastMFAAt: mfaMethod ? new Date() : undefined,
            lastUsedMFAType: mfaMethod ?? undefined,
        } satisfies Prisma.DeviceUpdateInput,
    });
    return {
        account: {
            ...account,
            lastUsedAt: new Date().toISOString(),
        },
        isNewDevice: false,
    };
}

type CreateSessionProps = {
    deviceId: string;
    userLoginData: UserLoginData;
    mfaUsed: boolean;
    absoluteEOL: Date;
    now: Date;
}
/**
 * Every login creates a new session, its lifetime is fixed at this point (#509).
 * Earlier valid sessions of the same device (browser + user) are ended.
 */
const createSession = async (client: DbTransactionClient, props: CreateSessionProps): Promise<Session> => {
    const { deviceId, userLoginData, mfaUsed, absoluteEOL, now } = props;
    const { user, agent, ipAddress } = userLoginData;

    // their active refresh tokens are revoked by __unsecuredCreateLoginRefreshToken
    await client.session.updateMany({
        where: { deviceId, userId: user.id, valid: true },
        data: { valid: false },
    });

    return client.session.create({
        data: {
            deviceId,
            userId: user.id,
            valid: true,
            mfaUsed,
            absoluteEOL,
            lastUsedAt: now,
            userAgent: JSON.stringify(agent),
            lastLoginAt: now,
            lastIpAddress: ipAddress,
        }
    });
}
