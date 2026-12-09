import { prisma } from "@/lib/db";
import { Prisma } from "@/prisma/client";
import { ReadonlyRequestCookies } from "next/dist/server/web/spec-extension/adapters/request-cookies";
import { deviceSecretMatches, DeviceIdsCookie, DeviceIdsCookieAccount, generateDeviceSecret, hashDeviceSecret, setDeviceAccountCookie, UserAgent } from "../helper";

const deviceInclude = {
    include: { sessions: true },
} satisfies Prisma.DeviceDefaultArgs;
export type LoginDevice = Prisma.DeviceGetPayload<typeof deviceInclude>;

/**
 * Loads the device of the cookie account. A device is only returned if deviceId, userId and the device secret all match.
 * Any mismatch means "unknown device" and returns null.
 */
export const getValidatedDevice = async (account: DeviceIdsCookieAccount | null, userId: string): Promise<LoginDevice | null> => {
    if (!account || account.userId !== userId) {
        return null;
    }

    const device = await prisma.device.findFirst({
        where: {
            id: account.deviceId,
            userId,
            valid: true,
        },
        ...deviceInclude,
    });
    if (!device || !deviceSecretMatches(account.deviceSecret, device.secretHash)) {
        return null;
    }
    return device;
}

type RegisterDeviceProps = {
    userId: string;
    organisationId: string;
    userAgent: UserAgent;
    ipAddress: string;
    cookieList: ReadonlyRequestCookies;
    accountCookie: DeviceIdsCookie | null;
}
/**
 * Creates a new device with a fresh device secret for the user and stores it in the device cookie.
 * The entry does not become the cookie's lastUsed entry; that happens in handleSuccessfulLogin.
 * Must only be called after the user's password was verified.
 */
export const registerDevice = async (props: RegisterDeviceProps): Promise<{ device: LoginDevice, account: DeviceIdsCookieAccount }> => {
    const { userId, organisationId, userAgent, ipAddress, cookieList, accountCookie } = props;
    const deviceSecret = generateDeviceSecret();

    const device = await prisma.device.create({
        data: {
            userId,
            name: `${userAgent.os.name} ${userAgent.os.version} - ${userAgent.browser.name}`.substring(0, 50),
            secretHash: hashDeviceSecret(deviceSecret),
            lastIpAddress: ipAddress,
            lastUsedAt: new Date(),
            userAgent: JSON.stringify(userAgent),
        },
        ...deviceInclude,
    });

    const account: DeviceIdsCookieAccount = {
        deviceId: device.id,
        deviceSecret,
        organisationId,
        userId,
        lastUsedAt: new Date().toISOString(),
    };
    // The login is not complete yet (MFA may follow): handleSuccessfulLogin makes this entry lastUsed.
    setDeviceAccountCookie({ cookieList, accountCookie, account, asLastUsed: false });

    return { device, account };
}
