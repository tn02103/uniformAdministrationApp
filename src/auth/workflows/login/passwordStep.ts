import { AuthenticationException } from "../../shared/errors";
import { sendPasswordCompromisedEmail } from "@/lib/email/passwordCompromisedEmail";
import { emailSchema, LoginPasswordFormSchema, LoginPasswordFormType } from "@/zod/auth";
import { userNameSchema } from "@/zod/user";
import { compare } from "bcrypt";
import z from "zod";
import type { LoginMfaMethod } from "../../data/twoFactorApp";
import * as Limits from "../../shared/limits";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { RequestCookies } from "../../shared/request";
import { isMfaRequired } from "../mfa/isMfaRequired";
import { completeLogin } from "./completeLogin";
import { createAndSendEmailCode, LoginFailure, registerFailedAttempt, resolveLoginContext, runLoginAction, toLogData, UserLoginData } from "./loginHelpers";
import { AccessTokens, AuditLogs, LoginChallenges, TwoFactorApps, Users } from "../../data";

export type LoginReturnType = { loginSuccessful: true } | {
    loginSuccessful: false;
    exceptionType: "TwoFactorRequired";
    /** Second factors the user can choose from; the first one is the default */
    methods: LoginMfaMethod[];
} | {
    loginSuccessful: false;
    exceptionType: LoginFailure["exceptionType"];
};

/**
 * Checks that the user may log in and that the password is correct.
 * Creates nothing: neither device nor session.
 * @throws AuthenticationException if the user is deleted / blocked or the password is wrong
 */
const verifyPassword = async (userLoginData: UserLoginData, password: string): Promise<void> => {
    const { user } = userLoginData;
    const logData = toLogData(userLoginData);
    if (user.recDelete) {
        await compare(password, Users.DUMMY_PASSWORD_HASH); // answered like an unknown user, so it has to take as long
        throw new AuthenticationException("User has been deleted", "AuthenticationFailed", LogDebugLevel.WARNING, logData);
    }

    if (!user.active) {
        throw new AuthenticationException("User is blocked", "User Blocked", LogDebugLevel.WARNING, logData);
    }

    // The hash is loaded only here, so it never travels along in userLoginData (e.g. in exception data)
    const passwordHash = await Users.getPasswordHash(user.id);
    if (!passwordHash) {
        throw new Error("User not found");
    }
    if (!await compare(password, passwordHash)) {
        const { locked } = await registerFailedAttempt(user, "password", logData);
        if (locked) {
            throw new AuthenticationException("User is now blocked due to too many failed login attempts", "User Blocked", LogDebugLevel.WARNING, logData);
        }
        throw new AuthenticationException("Failed login attempt: Invalid password", "AuthenticationFailed", LogDebugLevel.INFO, logData);
    }
}

/**
 * Creates the login challenge (password was correct, MFA required) and sets the challenge cookie.
 * @throws AuthenticationException TooManyRequests if the user's challenge-creation limit is reached. The response is
 * the same for email and TOTP Users.
 */
const startMfaChallenge = async (userLoginData: UserLoginData, cookieList: RequestCookies): Promise<LoginMfaMethod[]> => {
    const { user, ipAddress, agent } = userLoginData;
    const logData = toLogData(userLoginData);

    const limit = await Limits.ChallengeCreation.consume(user.id);
    if (!limit.allowed) {
        if (limit.firstHit) {
            await AuditLogs.logSecurityEntry({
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

    const methods = await TwoFactorApps.getLoginMfaMethods(user);
    const codeHash = methods[0].type === "email"
        ? await createAndSendEmailCode({ user, logData, action: "LOGIN_MFA_CHALLENGE" })
        : null;
    const { id, secret } = await LoginChallenges.create({
        userId: user.id,
        organisationId: user.organisationId,
        methodIds: methods.map(m => m.id),
        codeHash,
        ipAddress,
        userAgent: agent,
    });
    LoginChallenges.setCookie(cookieList, id, secret);

    const totpCount = methods.filter(m => m.type === "totp").length;
    await AuditLogs.logSecurityEntry({
        ...logData,
        success: true,
        debugLevel: LogDebugLevel.INFO,
        action: "LOGIN_MFA_CHALLENGE",
        details: `MFA challenge created (methods: email, totp apps: ${totpCount}, default: ${methods[0].type}; device: ${userLoginData.device ? "known" : "unknown"})`,
    });
    return methods;
}

/**
 * Password step of the login. If a second factor is required, a login challenge is created and bound to the
 * browser by the httpOnly challenge cookie; the MFA step (`userLoginMfa`) completes the login.
 * No device and no session is created before the whole login succeeded.
 */
export const userLogin = async (props: LoginPasswordFormType): Promise<LoginReturnType> => runLoginAction<LoginReturnType>({
    action: "LOGIN_ATTEMPT",
    timingDelay: true,
    // a failed login must not keep the access token of a user previously logged in on this browser
    onAuthenticationFailure: AccessTokens.destroy,
    toResult: ({ exceptionType }) => ({ loginSuccessful: false, exceptionType }),
}, async ({ cookieList, ipAddress, agent, logData }) => {
    // ######## INPUT ########
    const parsed = LoginPasswordFormSchema.safeParse(props);
    if (!parsed.success) {
        await Limits.LoginIp.consume(ipAddress, "invalidInput", agent);
        throw new AuthenticationException("Props could not be passed via zod schema", "UnknownError", LogDebugLevel.CRITICAL, logData);
    }

    const identifierValid = z.union([emailSchema, userNameSchema]).safeParse(parsed.data.identifier).success;
    if (!identifierValid) {
        await Limits.LoginIp.consume(ipAddress, "invalidInput", agent);
        throw new AuthenticationException("Identifier did not match email or username schema", "AuthenticationFailed", LogDebugLevel.INFO, logData);
    }

    const formData = parsed.data;
    const [organisation, user] = await Users.findForLogin(formData.organisationId, formData.identifier);

    // ############# PRE AUTHENTICATION CHECKS #############
    if (!organisation || !user) {
        await compare(formData.password, Users.DUMMY_PASSWORD_HASH); // takes as long as the check of an existing user
    }
    if (!organisation) {
        await Limits.LoginIp.consume(ipAddress, "unknownOrganisation", agent);
        throw new AuthenticationException(`Failed login attempt: Organisation with id ${formData.organisationId} not found`, "AuthenticationFailed", LogDebugLevel.WARNING, logData);
    }

    logData.organisationId = organisation.id;
    if (!user) {
        await Limits.LoginIp.consume(ipAddress, "failedAttempt", agent);
        // Never log the typed identifier: people type their password into this field by mistake
        throw new AuthenticationException("Failed login attempt: User not found", "AuthenticationFailed", LogDebugLevel.INFO, logData);
    }

    // Read-only: an unknown device is only created once the whole login succeeded
    const userLoginData = await resolveLoginContext({ cookieList, user, organisation, ipAddress, agent });

    // ############# AUTHENTICATION #############
    await verifyPassword(userLoginData, formData.password).catch(async (e) => {
        if (e instanceof AuthenticationException) {
            await Limits.LoginIp.consume(ipAddress, "failedAttempt", agent, userLoginData.device?.id);
        }
        throw e;
    });

    if (isMfaRequired({ user, organisationConfiguration: organisation.organisationConfiguration })) {
        const methods = await startMfaChallenge(userLoginData, cookieList);

        // A login in progress must not keep the access token of a user previously logged in on this browser
        await AccessTokens.destroy();
        return {
            loginSuccessful: false,
            exceptionType: "TwoFactorRequired",
            methods,
        };
    }

    // ############# POST AUTHENTICATION #############
    await completeLogin({
        userLoginData,
        cookieList,
        mfaMethod: null,
    });

    return { loginSuccessful: true };
});
