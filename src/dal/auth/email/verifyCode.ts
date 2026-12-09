import { AuthenticationException, AuthenticationExceptionData } from "@/errors/Authentication";
import dayjs from "@/lib/dayjs";
import { prisma } from "@/lib/db";
import { sendTokenViaEmail } from "@/lib/email/emailToken";
import { headers } from "next/headers";
import { userAgent } from "next/server";
import { getIPAddress, logSecurityAuditEntry, RiskLevel, UserAgent, validateDeviceFingerprint } from "../helper";
import { LogDebugLevel } from "../LogDebugLeve.enum";

export const __unsecuredSendEmailVerifyCode = async (organisationId: string, userId: string, data: { userAgent: UserAgent, ipAddress: string, deviceId: string }) => {
    const logAudit = (success: boolean, details: string) => logSecurityAuditEntry({
        ipAddress: data.ipAddress,
        organisationId,
        userId,
        deviceId: data.deviceId,
        action: "SEND_EMAIL_CODE",
        success,
        details,
        userAgent: data.userAgent,
        debugLevel: success ? LogDebugLevel.SUCCESS : LogDebugLevel.INFO,
    });

    const user = await prisma.user.findUniqueOrThrow({
        where: {
            id: userId,
        }
    });

    await prisma.emailToken.deleteMany({
        where: {
            userId,
        }
    });

    // Generate a 6-digit token with only digits
    const token = Math.floor(100000 + Math.random() * 900000).toString();

    await prisma.emailToken.create({
        data: {
            userId: user.id,
            token: token,
            endOfLive: dayjs().add(1, 'hour').toDate(),
            ipAddress: data.ipAddress,
            userAgent: JSON.stringify(data.userAgent),
            deviceId: data.deviceId,
        },
    });

    await sendTokenViaEmail(user, token);
    logAudit(true, 'Verification code sent');
};


/**
 * Verifies an email MFA code.
 * @param deviceId id of the device validated during login (deviceId, userId and device secret matched). The code is bound to this device.
 */
export const verifyEmailCode = async (organisationId: string, userId: string, token: string, deviceId: string | undefined): Promise<void> => {
    const headerList = await headers();
    const ipAddress = getIPAddress(headerList);
    const agent = userAgent({ headers: headerList });
    if (!deviceId) throw new AuthenticationException(
        'Device not recognized. Please login again.',
        "AuthenticationFailed",
        LogDebugLevel.WARNING,
        { ipAddress, userId, organisationId, userAgent: agent }
    );

    const exceptionData = {
        userId,
        ipAddress,
        organisationId,
        userAgent: agent,
        deviceId,
    } satisfies AuthenticationExceptionData;

    const tokenEntry = await prisma.emailToken.findFirst({
        where: {
            userId,
            token,
        }
    });
    if (!tokenEntry) {
        throw new AuthenticationException('Invalid email verification code. Token not found', "AuthenticationFailed", LogDebugLevel.INFO, exceptionData);
    }

    if (tokenEntry.usedAt) {
        throw new AuthenticationException('Invalid email verification code. Token already used', "AuthenticationFailed", LogDebugLevel.CRITICAL, exceptionData);
    }

    if (dayjs(tokenEntry.endOfLive).isBefore(dayjs())) {
        throw new AuthenticationException('Invalid email verification code. Token expired', "AuthenticationFailed", LogDebugLevel.INFO, exceptionData);
    }

    await prisma.emailToken.update({
        where: {
            id: tokenEntry.id,
        },
        data: {
            usedAt: new Date(),
            usedIpAddress: ipAddress,
            usedUserAgent: JSON.stringify(agent),
        }
    });

    const fingerprintResult = await validateDeviceFingerprint({
        current: {
            userAgent: agent,
            ipAddress: ipAddress,
            deviceId,
        },
        expected: {
            userAgent: tokenEntry.userAgent,
            ipAddress: tokenEntry.ipAddress,
            deviceId: tokenEntry.deviceId,
        }
    });
    if (fingerprintResult.riskLevel !== RiskLevel.LOW) {
        const message = `
            Invalid email verification code -> Device fingerprint validation failed: 
            ${fingerprintResult.reasons.join(', ')}, 
            Risk level: ${fingerprintResult.riskLevel}
        `;
        throw new AuthenticationException(
            message,
            "AuthenticationFailed",
            fingerprintResult.riskLevel === RiskLevel.SEVERE ? LogDebugLevel.CRITICAL : LogDebugLevel.WARNING,
            exceptionData
        );
    }
    if (ipAddress !== tokenEntry.ipAddress) {
        const message = `
            Invalid email verification code -> IP address mismatch: 
            expected: ${tokenEntry.ipAddress}, 
            actual: ${ipAddress}`;

        throw new AuthenticationException(message, "AuthenticationFailed", LogDebugLevel.INFO, exceptionData);
    }
    return;
};
