import { AuthenticationException } from "@/errors/Authentication";
import dayjs from "@/lib/dayjs";
import { prisma } from "@/lib/db";
import { getIronSession } from "@/lib/ironSession";
import { Prisma, Session } from "@/prisma/client";
import { ReadonlyRequestCookies } from "next/dist/server/web/spec-extension/adapters/request-cookies";
import { UserLoginData } from ".";
import { calculateSessionLifetime, DeviceIdsCookie, DeviceIdsCookieAccount, logSecurityAuditEntry, RiskLevel, setDeviceAccountCookie, UserAgent } from "../helper";
import { AuthConfig } from "../config";
import { issueNewAccessToken, issueNewRefreshToken } from "../helper.tokens";
import { LogDebugLevel } from "../LogDebugLeve.enum";
import { LoginDevice } from "./device";

// ############## POST AUTHENTICATION ##################
type HandleSuccessfulLoginProps = {
    userLoginData: UserLoginData;
    cookieList: ReadonlyRequestCookies;
    accountCookie: DeviceIdsCookie | null;
    mfaMethod: null | "email" | "totp";
}
export const handleSuccessfulLogin = async (props: HandleSuccessfulLoginProps): Promise<void> => {
    const { userLoginData, cookieList, accountCookie, mfaMethod } = props;
    const { user, organisationId, ipAddress, agent, fingerprint } = userLoginData;

    const { device, account: deviceAccount } = userLoginData;
    if (!device || !deviceAccount) {
        // verifyUser registers unknown devices, so this should never happen
        throw new AuthenticationException("No validated device after successful authentication", "UnknownError", LogDebugLevel.CRITICAL, userLoginData);
    }
    const isNewDevice = device.sessions.length === 0;

    const [account, dbSession] = await handleDeviceUsage({
        device,
        account: deviceAccount,
        isNewDevice,
        accountCookie,
        organisationId: organisationId,
        userAgent: agent,
        ipAddress,
        userId: user.id,
        cookieList: cookieList,
        riskLevel: fingerprint.riskLevel,
        mfaMethod,
    });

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

    const ironSession = await getIronSession();

    await prisma.user.update({
        where: { id: user.id },
        data: {
            lastLoginAt: new Date(),
            failedLoginCount: 0,
        }
    });

    await issueNewRefreshToken({
        cookieList,
        userId: user.id,
        deviceId: account.deviceId,
        sessionId: dbSession.id,
        ipAddress,
        endOfLife: sessionEOL,
        logData: userLoginData,
        mode: "new",
    });
    await issueNewAccessToken({
        ironSession,
        user,
        organisation: userLoginData.organisation,
        sessionId: dbSession.id,
        deviceId: account.deviceId,
    });
    await logSecurityAuditEntry({
        userId: user.id,
        organisationId: organisationId,
        success: true,
        ipAddress,
        userAgent: agent,
        details: "Successful login",
        action: "LOGIN_ATTEMPT",
        deviceId: account.deviceId,
        debugLevel: LogDebugLevel.SUCCESS,
    });
};

type HandleDeviceUsageProps = {
    device: LoginDevice;
    account: DeviceIdsCookieAccount;
    isNewDevice: boolean;
    accountCookie: DeviceIdsCookie | null;
    organisationId: string;
    userAgent: UserAgent;
    ipAddress: string;
    userId: string;
    cookieList: ReadonlyRequestCookies;
    mfaMethod: null | "email" | "totp";
    riskLevel: RiskLevel;
}
/**
 * Updates the validated device, reuses or creates the session and updates the device cookie.
 * @param props 
 * @returns The current device account information and the session.
 */
const handleDeviceUsage = async (props: HandleDeviceUsageProps): Promise<[DeviceIdsCookieAccount, Session]> => {
    const { device, isNewDevice, accountCookie, userAgent, ipAddress, userId, cookieList, mfaMethod, riskLevel } = props;

    // ##### UPDATE DEVICE ENTRY #####
    await prisma.device.update({
        where: { id: device.id, userId },
        data: {
            lastIpAddress: ipAddress,
            lastUsedAt: new Date(),
            userAgent: JSON.stringify(userAgent),
            lastMFAAt: mfaMethod ? new Date() : undefined,
            lastUsedMFAType: mfaMethod ? (mfaMethod === "totp" ? "totp" : "email") : undefined,
        } satisfies Prisma.DeviceUpdateInput,
    });

    // ##### VALIDATE ACTIVE SESSION #####
    const activeSession = isNewDevice ? null : await prisma.session.findFirst({
        where: {
            deviceId: device.id,
            userId,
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
    let session;
    if (activeSession) {
        session = await prisma.session.update({
            where: { id: activeSession.id },
            data: {
                userAgent: JSON.stringify(userAgent),
                lastLoginAt: new Date(),
                sessionRL: String(riskLevel),
                lastIpAddress: ipAddress,
            }
        });
    } else {
        session = await prisma.session.create({
            data: {
                deviceId: device.id,
                userId,
                valid: true,
                userAgent: JSON.stringify(userAgent),
                lastLoginAt: new Date(),
                sessionRL: isNewDevice ? "newDevice" : String(riskLevel),
                lastIpAddress: ipAddress,
            }
        });
    }

    // ##### UPDATE AUTH COOKIE #####
    const account: DeviceIdsCookieAccount = {
        ...props.account,
        lastUsedAt: new Date().toISOString(),
    };
    setDeviceAccountCookie({ cookieList, accountCookie, account });

    return [account, session];
}
