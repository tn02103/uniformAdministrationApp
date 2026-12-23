"use server";

import { AuthenticationException, AuthenticationExceptionData } from "@/errors/Authentication";
import { prisma } from "@/lib/db";
import { sendPasswordCompromisedEmail } from "@/lib/email/passwordCompromisedEmail";
import { getIronSession } from "@/lib/ironSession";
import { emailSchema, LoginPasswordFormSchema, LoginPasswordFormType } from "@/zod/auth";
import { userNameSchema } from "@/zod/user";
import { cookies, headers } from "next/headers";
import { userAgent } from "next/server";
import { setTimeout } from "timers/promises";
import z from "zod";
import { getIPAddress, logSecurityAuditEntry, UserAgent } from "../helper";
import { LogDebugLevel } from "../LogDebugLevel.enum";
import { createLoginChallenge, getLoginMfaMethods, LoginMfaMethod, setChallengeCookie } from "./challenge";
import { resolveLoginContext, UserLoginData } from "./device";
import { handleSuccessfulLogin } from "./handleSuccessfulLogin";
import { isMfaRequired } from "./isMfaRequired";
import { consumeChallengeCreationLimit, IpPenalty, loginIpLimit } from "./limits";
import { verifyUser } from "./verifyUser";

export type LoginReturnType = { loginSuccessful: true } | {
    loginSuccessful: false;
    exceptionType: "TwoFactorRequired";
    /** Second factors the user can choose from; the first one is the default */
    methods: LoginMfaMethod[];
} | {
    loginSuccessful: false;
    exceptionType: "AuthenticationFailed" | "User Blocked" | "TooManyRequests" | "UnknownError";
};

/**
 * Password step of the login. If a second factor is required, a login challenge is created and bound to the
 * browser by the httpOnly challenge cookie; the MFA step (`LoginMfa`) completes the login.
 * No device and no session is created before the whole login succeeded.
 */
export const Login = async (props: LoginPasswordFormType): Promise<LoginReturnType> => {
    try {
        await setTimeout(Math.random() * 100); // Mitigate timing analysis attacks by adding random delay between 0ms and 100ms

        // ######## DATA COLLECTION ########
        const headerList = await headers();
        const cookieList = await cookies();
        const ipAddress = getIPAddress(headerList);
        const agent: UserAgent = userAgent({ headers: headerList });
        const loginLogData: AuthenticationExceptionData = {
            ipAddress,
            userAgent: agent,
        }

        if (await loginIpLimit.isReached(ipAddress)) {
            throw new AuthenticationException("Too many requests from this IP address", "TooManyRequests", LogDebugLevel.WARNING, loginLogData);
        }

        const parsed = LoginPasswordFormSchema.safeParse(props);
        if (!parsed.success) {
            await loginIpLimit.consume(ipAddress, IpPenalty.invalidInput, agent);
            throw new AuthenticationException("Props could not be passed via zod schema", "UnknownError", LogDebugLevel.CRITICAL, loginLogData);
        }

        const identifierValid = z.union([emailSchema, userNameSchema]).safeParse(props.identifier).success;
        if (!identifierValid) {
            await loginIpLimit.consume(ipAddress, IpPenalty.invalidInput, agent);
            throw new AuthenticationException("Identifier did not match email or username schema", "AuthenticationFailed", LogDebugLevel.INFO, loginLogData);
        }

        const formData = parsed.data;
        const isEmail = formData.identifier.includes('@');
        const [organisation, user] = await prisma.$transaction([
            prisma.organisation.findFirst({
                where: { id: formData.organisationId },
                include: { organisationConfiguration: true },
            }),
            prisma.user.findFirst({
                where: isEmail
                    ? { email: formData.identifier, organisationId: formData.organisationId }
                    : { username: formData.identifier, organisationId: formData.organisationId },
            }),
        ]);

        // ############# PRE AUTHENTICATION CHECKS #############
        if (!organisation) {
            await loginIpLimit.consume(ipAddress, IpPenalty.unknownOrganisation, agent);
            throw new AuthenticationException(`Failed login attempt: Organisation with id ${formData.organisationId} not found`, "AuthenticationFailed", LogDebugLevel.WARNING, loginLogData);
        }

        loginLogData.organisationId = organisation.id;
        if (!user) {
            await loginIpLimit.consume(ipAddress, IpPenalty.failedAttempt, agent);
            throw new AuthenticationException(`Failed login attempt: User with identifier ${formData.identifier} not found`, "AuthenticationFailed", LogDebugLevel.INFO, loginLogData);
        }

        // Read-only: an unknown device is only created once the whole login succeeded
        const userLoginData = await resolveLoginContext({ cookieList, user, organisation, ipAddress, agent });

        // ############# AUTHENTICATION #############
        await verifyUser({
            userData: userLoginData,
            password: formData.password,
        }).catch(async (e) => {
            if (e instanceof AuthenticationException) {
                await loginIpLimit.consume(ipAddress, IpPenalty.failedAttempt, agent, userLoginData.deviceId);
            }
            throw e;
        });

        if (isMfaRequired({ user, organisationConfiguration: organisation.organisationConfiguration })) {
            const methods = await startMfaChallenge(userLoginData, cookieList);

            // A login in progress must not keep the access token of a user previously logged in on this browser
            (await getIronSession()).destroy();
            return {
                loginSuccessful: false,
                exceptionType: "TwoFactorRequired",
                methods,
            };
        }

        // ############# POST AUTHENTICATION #############
        await handleSuccessfulLogin({
            userLoginData,
            cookieList,
            mfaMethod: null,
        });

        return { loginSuccessful: true };
    } catch (e) {
        if (!(e instanceof AuthenticationException)) {
            console.error("Uncaught login error:", e);
            return {
                loginSuccessful: false,
                exceptionType: "UnknownError"
            };
        }

        const session = await getIronSession();
        session.destroy();

        // Limits log once when they are reached, not for every blocked request
        if (e.exceptionType !== "TooManyRequests") {
            await logSecurityAuditEntry({
                ...e.data,
                success: false,
                debugLevel: e.debugLevel,
                action: "LOGIN_ATTEMPT",
                details: e.message,
            });
        }

        return {
            loginSuccessful: false,
            exceptionType: e.exceptionType as "AuthenticationFailed" | "User Blocked" | "TooManyRequests" | "UnknownError",
        }
    }
};

/**
 * Creates the login challenge (password was correct, MFA required) and sets the challenge cookie.
 * @throws AuthenticationException TooManyRequests if the user's challenge-creation limit is reached. The response is
 * the same for email and TOTP users.
 */
const startMfaChallenge = async (userLoginData: UserLoginData, cookieList: Awaited<ReturnType<typeof cookies>>): Promise<LoginMfaMethod[]> => {
    const { user, ipAddress } = userLoginData;
    const logData: AuthenticationExceptionData = {
        ipAddress,
        userAgent: userLoginData.agent,
        organisationId: userLoginData.organisationId,
        userId: user.id,
        deviceId: userLoginData.deviceId,
    };

    const limit = await consumeChallengeCreationLimit(user.id);
    if (!limit.allowed) {
        if (limit.firstHit) {
            await logSecurityAuditEntry({
                ...logData,
                success: false,
                debugLevel: LogDebugLevel.WARNING,
                action: "LOGIN_MFA_CHALLENGE",
                details: "Challenge-creation limit of the user reached (password was correct)",
            });
            await sendPasswordCompromisedEmail(user.id);
        }
        throw new AuthenticationException("Challenge-creation limit reached", "TooManyRequests", LogDebugLevel.WARNING, logData);
    }

    const methods = await getLoginMfaMethods(user);
    const { id, secret } = await createLoginChallenge({ user, methods, ipAddress, logData });
    setChallengeCookie(cookieList, id, secret);

    const totpCount = methods.filter(m => m.type === "totp").length;
    await logSecurityAuditEntry({
        ...logData,
        success: true,
        debugLevel: LogDebugLevel.INFO,
        action: "LOGIN_MFA_CHALLENGE",
        details: `MFA challenge created (methods: email, totp apps: ${totpCount}, default: ${methods[0].type}; device: ${userLoginData.device ? "known" : "unknown"})`,
    });
    return methods;
}
