import { AuthenticationException, TwoFactorRequiredException } from "@/errors/Authentication";
import { prisma } from "@/lib/db";
import { sendUserBlockedEmail } from "@/lib/email/userBlockedEmail";
import { LoginFormType } from "@/zod/auth";
import { compare } from 'bcrypt';
import { ReadonlyRequestCookies } from "next/dist/server/web/spec-extension/adapters/request-cookies";
import { UserLoginData } from ".";
import { __unsecuredSendEmailVerifyCode } from "../email/verifyCode";
import { DeviceIdsCookie, verifyMFAToken } from "../helper";
import { LogDebugLevel } from "../LogDebugLeve.enum";
import { checkMFARequired } from "./checkMFARequired";
import { registerDevice } from "./device";

export type VerifyUserProps = {
    userData: UserLoginData;
    loginFormData: LoginFormType;
    cookieList: ReadonlyRequestCookies;
    accountCookie: DeviceIdsCookie | null;
}
/**
 * Retrieves the active user for a given email and organisation. Handles cases where user does not exists or is blocked.
 * @param props
 * @returns returns a user, or the errorResponse if not found or blocked
 */
export const verifyUser = async (props: VerifyUserProps): Promise<{ mfaMethod: null | "email" | "totp" }> => {
    const { userData, loginFormData, cookieList, accountCookie } = props;
    const { user, organisationId, fingerprint } = userData;
    if (user.recDelete) {
        throw new AuthenticationException("User has been deleted", "AuthenticationFailed", LogDebugLevel.WARNING, userData);
    }

    if (!user.active) {
        throw new AuthenticationException("User is blocked", "User Blocked", LogDebugLevel.WARNING, userData);
    }

    const isValidPassword = await compare(loginFormData.password, user.password);
    if (!isValidPassword) {
        const updatedUser = await prisma.user.update({
            where: { id: user.id },
            data: { failedLoginCount: { increment: 1 } }
        });
        if (updatedUser.failedLoginCount >= 10) {
            await prisma.user.update({
                where: { id: user.id },
                data: { active: false }
            });
            await prisma.refreshToken.updateMany({
                where: {
                    userId: user.id,
                },
                data: {
                    status: "revoked",
                }
            });
            await sendUserBlockedEmail(user.id);
            throw new AuthenticationException("User is now blocked due to too many failed login attempts", "User Blocked", LogDebugLevel.WARNING, userData);
        }
        throw new AuthenticationException("Failed login attempt: Invalid password", "AuthenticationFailed", LogDebugLevel.INFO, userData);
    }

    // Register unknown devices only after the password was verified.
    // The device must exist before the MFA challenge so the email code can be bound to it.
    if (!userData.device) {
        const { device, account } = await registerDevice({
            userId: user.id,
            organisationId,
            userAgent: userData.agent,
            ipAddress: userData.ipAddress,
            cookieList,
            accountCookie,
        });
        userData.device = device;
        userData.account = account;
        userData.deviceId = device.id;
    }
    const device = userData.device;

    // 2FA Check
    const { secondFactor } = loginFormData;
    if (secondFactor) {
        await verifyMFAToken(secondFactor.token, user.id, secondFactor.method, organisationId, userData);
        return {
            mfaMethod: secondFactor.method === "email" ? "email" : "totp"
        };
    }

    const { mfaMethod } = await checkMFARequired({
        userId: user.id,
        riskLevel: fingerprint.riskLevel,
    });
    if (mfaMethod === null) {
        return { mfaMethod: null };
    }

    if (mfaMethod === "email") {
        await __unsecuredSendEmailVerifyCode(organisationId, user.id, {
            userAgent: userData.agent,
            ipAddress: userData.ipAddress,
            deviceId: device.id,
        });
    }
    throw new TwoFactorRequiredException("Two factor authentication required", mfaMethod, userData);
};
