import { AuthenticationException } from "@/errors/Authentication";
import dayjs from "@/lib/dayjs";
import { prisma, DbTransactionClient } from "@/lib/db";
import { getIronSession } from "@/lib/ironSession";
import { Prisma, Session } from "@/prisma/client";
import { ReadonlyRequestCookies } from "next/dist/server/web/spec-extension/adapters/request-cookies";
import { AuthConfig } from "../config";
import { calculateSessionLifetime, DeviceIdsCookieAccount, logSecurityAuditEntry, setDeviceAccountCookie } from "../helper";
import { __unsecuredCreateLoginRefreshToken, issueNewAccessToken, setRefreshTokenCookie } from "../helper.tokens";
import { LogDebugLevel } from "../LogDebugLeve.enum";
import { __unsecuredCreateDevice, UserLoginData } from "./device";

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
 * One DB transaction: reset failure counter, create or update the device, create or reuse the session,
 * create the refresh token. Cookies and the access token are only set after the commit.
 */
export const handleSuccessfulLogin = async (props: HandleSuccessfulLoginProps): Promise<void> => {
    const { userLoginData, cookieList, mfaMethod, inTransaction } = props;
    const { user, organisationId, ipAddress, agent, fingerprint, device } = userLoginData;
    const isNewDevice = !device || device.sessions.length === 0;

    const sessionEOL = calculateSessionLifetime({
        isNewDevice,
        lastPWValidation: new Date(),
        mfa: mfaMethod ? {
            lastValidation: new Date(),
            type: mfaMethod,
        } : undefined,
        fingerprintRisk: fingerprint.riskLevel,
        userRole: user.role,
    });
    if (!sessionEOL) {
        throw new AuthenticationException(
            "Session lifetime could not be determined, password re-authentication required",
            "AuthenticationFailed",
            LogDebugLevel.CRITICAL,
            userLoginData
        );
    }

    const { account, session, refreshToken } = await prisma.$transaction(async (client) => {
        await inTransaction?.(client);

        await client.user.update({
            where: { id: user.id },
            data: {
                lastLoginAt: new Date(),
                failedLoginCount: 0,
            }
        });

        const account = await upsertDevice(client, userLoginData, mfaMethod);
        const session = await createOrReuseSession(client, {
            deviceId: account.deviceId,
            userLoginData,
            isNewDevice,
        });
        const refreshToken = await __unsecuredCreateLoginRefreshToken(client, {
            userId: user.id,
            deviceId: account.deviceId,
            sessionId: session.id,
            ipAddress,
            endOfLife: sessionEOL,
        });
        return { account, session, refreshToken };
    }, { timeout: 10000 });

    // ##### AFTER COMMIT: COOKIES #####
    setDeviceAccountCookie({ cookieList, accountCookie: userLoginData.accountCookie, account });
    setRefreshTokenCookie(cookieList, refreshToken, sessionEOL);
    await issueNewAccessToken({
        ironSession: await getIronSession(),
        user,
        organisation: userLoginData.organisation,
        sessionId: session.id,
        deviceId: account.deviceId,
    });

    await logSecurityAuditEntry({
        userId: user.id,
        organisationId,
        success: true,
        ipAddress,
        userAgent: agent,
        details: `Successful login (mfa: ${mfaMethod ?? "none"}, new device: ${isNewDevice ? "yes" : "no"})`,
        action: "LOGIN_ATTEMPT",
        deviceId: account.deviceId,
        debugLevel: LogDebugLevel.SUCCESS,
    });
};

/**
 * Updates the validated device, or creates a new one if the device is unknown.
 * @returns the device cookie account to store after the commit
 */
const upsertDevice = async (client: DbTransactionClient, userLoginData: UserLoginData, mfaMethod: null | "email" | "totp"): Promise<DeviceIdsCookieAccount> => {
    const { device, account, user, organisationId, agent, ipAddress } = userLoginData;
    if (!device || !account) {
        const created = await __unsecuredCreateDevice(client, {
            userId: user.id,
            organisationId,
            userAgent: agent,
            ipAddress,
            mfaMethod,
        });
        return created.account;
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
        ...account,
        lastUsedAt: new Date().toISOString(),
    };
}

type CreateOrReuseSessionProps = {
    deviceId: string;
    userLoginData: UserLoginData;
    isNewDevice: boolean;
}
/** Reuses the active session of a known device or creates a new one. */
const createOrReuseSession = async (client: DbTransactionClient, props: CreateOrReuseSessionProps): Promise<Session> => {
    const { deviceId, userLoginData, isNewDevice } = props;
    const { user, agent, ipAddress, fingerprint } = userLoginData;

    const activeSession = isNewDevice ? null : await client.session.findFirst({
        where: {
            deviceId,
            userId: user.id,
            valid: true,
            refreshTokens: {
                some: {
                    status: "active",
                    issuedAt: {
                        gte: dayjs().subtract(AuthConfig.inactiveCutoff, "minutes").toDate()
                    }
                }
            }
        }
    });
    if (activeSession) {
        return client.session.update({
            where: { id: activeSession.id },
            data: {
                userAgent: JSON.stringify(agent),
                lastLoginAt: new Date(),
                sessionRL: String(fingerprint.riskLevel),
                lastIpAddress: ipAddress,
            }
        });
    }
    return client.session.create({
        data: {
            deviceId,
            userId: user.id,
            valid: true,
            userAgent: JSON.stringify(agent),
            lastLoginAt: new Date(),
            sessionRL: isNewDevice ? "newDevice" : String(fingerprint.riskLevel),
            lastIpAddress: ipAddress,
        }
    });
}
