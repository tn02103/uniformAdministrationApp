import { DbTransactionClient, DbUser, prisma } from "@/lib/db";
import { hash } from "bcrypt";

/** Failed attempts at which the account is locked (a locked user: active = false and failedLoginCount ≥ this) */
export const LOCKOUT_THRESHOLD = 10;

const SALT_ROUNDS = 12;

/**
 * Hash of a random, discarded value with the cost factor of the real hashes (SALT_ROUNDS): change both together.
 * Compared when there is no user to check, so the response time does not reveal which users exist.
 */
export const DUMMY_PASSWORD_HASH = "$2b$12$zlmxfV9XpLNXMQFLFhpgje8GIV1a1t3sKvPqX1lAdmIIeCF8c9zP.";

// ########## READ ##########
/**
 * The organisation and the user with this email or username, as the password step needs them. Inactive users included.
 * @param identifier trimmed and lowercased (LoginPasswordFormSchema)
 */
export const findForLogin = (organisationId: string, identifier: string) =>
    prisma.$transaction([
        prisma.organisation.findFirst({
            where: { id: organisationId },
            include: { organisationConfiguration: true },
        }),
        prisma.user.findFirst({
            where: identifier.includes('@')
                ? { email: identifier, organisationId }
                : { username: identifier, organisationId },
        }),
    ]);

/** @param email trimmed and lowercased (ForgotPasswordSchema) */
export const findActiveByEmail = (organisationId: string, email: string) =>
    prisma.user.findFirst({
        where: { email, organisationId, recDelete: null, active: true },
    });

/** Password hash of the user, or null if the user does not exist. Load it only right before the comparison. */
export const getPasswordHash = async (userId: string): Promise<string | null> => {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { password: true },
    });
    return user?.password ?? null;
}

/** Whether the user has to change the password, or null if the user does not exist. */
export const isPasswordChangeRequired = async (userId: string): Promise<boolean | null> => {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { changePasswordOnLogin: true },
    });
    return user ? user.changePasswordOnLogin : null;
}

export const findWithTwoFactorApps = (tx: DbTransactionClient, userId: string, organisationId: string) =>
    tx.user.findUnique({
        where: { id: userId, organisationId },
        include: { organisation: true, twoFactorApps: true },
    });

export const getDefaultMfaMethod = async (tx: DbTransactionClient, userId: string, organisationId: string): Promise<string | null> => {
    const user = await tx.user.findUnique({
        where: { id: userId, organisationId },
        select: { default2FAMethod: true },
    });
    return user?.default2FAMethod ?? null;
}

/** Role of the user and the 2FA rule of the organisation, or null if the user does not exist. */
export const getMfaPolicy = (userId: string, organisationId: string) =>
    prisma.user.findUnique({
        where: { id: userId, organisationId },
        select: {
            role: true,
            organisation: {
                select: {
                    organisationConfiguration: {
                        select: { twoFactorAuthRule: true },
                    },
                },
            },
        },
    });

/** MFA settings of the user, the 2FA rule of the organisation and all TOTP apps (also unverified ones). */
export const findMfaConfiguration = (userId: string, organisationId: string) =>
    prisma.user.findUniqueOrThrow({
        where: { id: userId, organisationId },
        select: {
            role: true,
            twoFAEnabled: true,
            default2FAMethod: true,
            organisation: {
                select: {
                    organisationConfiguration: {
                        select: { twoFactorAuthRule: true },
                    },
                },
            },
            twoFactorApps: {
                orderBy: { createdAt: "asc" },
                select: {
                    id: true,
                    appName: true,
                    createdAt: true,
                    verifiedAt: true,
                    lastUsedAt: true,
                },
            },
        },
    });

/** Account details, 2FA rule of the organisation, verified TOTP apps and devices for the profile page. */
export const findProfile = (userId: string, organisationId: string) =>
    prisma.user.findUnique({
        where: { id: userId, organisationId },
        select: {
            id: true,
            name: true,
            username: true,
            email: true,
            role: true,
            active: true,
            twoFAEnabled: true,
            default2FAMethod: true,
            organisation: {
                select: {
                    name: true,
                    organisationConfiguration: {
                        select: {
                            twoFactorAuthRule: true,
                        },
                    },
                },
            },
            twoFactorApps: {
                where: {
                    verifiedAt: { not: null },
                },
                orderBy: {
                    verifiedAt: "asc",
                },
                select: {
                    id: true,
                    appName: true,
                    verifiedAt: true,
                },
            },
            devices: {
                select: {
                    id: true,
                    name: true,
                    createdAt: true,
                    lastUsedAt: true,
                    valid: true,
                },
            },
        },
    });

// ########## LOGIN STATE ##########
export const recordSuccessfulLogin = async (tx: DbTransactionClient, userId: string, now: Date): Promise<void> => {
    await tx.user.update({
        where: { id: userId },
        data: { lastLoginAt: now, failedLoginCount: 0 },
    });
}

/** Counts a failed login and returns the updated user. */
export const countFailedLogin = (userId: string): Promise<DbUser> =>
    prisma.user.update({
        where: { id: userId },
        data: { failedLoginCount: { increment: 1 } },
    });

/** Locks the account. The caller has to end the sessions and burn the login challenges. */
export const lock = async (tx: DbTransactionClient, userId: string): Promise<void> => {
    await tx.user.update({
        where: { id: userId },
        data: { active: false },
    });
}

// ########## PASSWORD ##########
/** Slow on purpose: call it before a transaction is opened, not inside. */
export const hashPassword = (password: string): Promise<string> => hash(password, SALT_ROUNDS);

type SetPasswordProps = {
    userId: string;
    organisationId: string;
    passwordHash: string;
    /** Left unchanged if not given */
    changePasswordOnLogin?: boolean;
    resetFailedLogins?: boolean;
}
/** Stores a new password. The caller has to end the sessions that must not survive the change. */
export const setPassword = async (tx: DbTransactionClient, props: SetPasswordProps): Promise<void> => {
    const { userId, organisationId, passwordHash, changePasswordOnLogin, resetFailedLogins } = props;
    await tx.user.update({
        where: { id: userId, organisationId },
        data: {
            password: passwordHash,
            changePasswordOnLogin,
            ...(resetFailedLogins ? { failedLoginCount: 0 } : {}),
        },
    });
}

// ########## MFA SETTINGS ##########
type MfaSettings = {
    twoFAEnabled?: boolean;
    /** "email", the id of a verified TOTP app, or null for no choice */
    default2FAMethod?: string | null;
}
/** Settings that are not given stay unchanged. */
export const updateMfaSettings = async (userId: string, organisationId: string, settings: MfaSettings, tx: DbTransactionClient = prisma): Promise<void> => {
    await tx.user.update({
        where: { id: userId, organisationId },
        data: settings,
    });
}
