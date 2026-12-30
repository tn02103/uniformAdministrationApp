import { DbTransactionClient, DbUser, prisma } from "@/lib/db";
import { TOTP } from "otpauth";

const TotpConfig = {
    digits: 6,
    period: 30,
    /** accepted time steps before and after the current one */
    window: 1,
} as const;

// ########## READ ##########
/** A second factor the user can use for a login challenge */
export type LoginMfaMethod =
    | { id: "email"; type: "email" }
    | { id: string; type: "totp"; name: string };

/**
 * Second factors the user may use: email plus every verified TOTP app. The user's default method comes first.
 */
export const getLoginMfaMethods = async (user: DbUser): Promise<LoginMfaMethod[]> => {
    const apps = await prisma.twoFactorApp.findMany({
        where: {
            userId: user.id,
            user: { organisationId: user.organisationId },
            verifiedAt: { not: null },
        },
        orderBy: { createdAt: "asc" },
    });
    const appMethods: LoginMfaMethod[] = apps.map(app => ({ id: app.id, type: "totp", name: app.appName }));
    const defaultApp = appMethods.find(m => m.id === user.default2FAMethod);
    if (defaultApp) {
        return [defaultApp, { id: "email", type: "email" }, ...appMethods.filter(m => m !== defaultApp)];
    }
    return [{ id: "email", type: "email" }, ...appMethods];
}

/** The app of the user with its secret, or null. */
export const findWithSecret = (tx: DbTransactionClient, appId: string, userId: string, organisationId: string) =>
    tx.twoFactorApp.findFirst({
        where: { id: appId, user: { id: userId, organisationId } },
        include: { user: true },
        omit: { secret: false },
    });

export const find = (appId: string, tx: DbTransactionClient = prisma) =>
    tx.twoFactorApp.findUnique({
        where: { id: appId },
        select: { id: true, userId: true, verifiedAt: true },
    });

/** Id and name of the app if it belongs to this user of the organisation, or null. */
export const findOfUser = (tx: DbTransactionClient, appId: string, userId: string, organisationId: string) =>
    tx.twoFactorApp.findUnique({
        where: { id: appId, userId, user: { organisationId } },
        select: { id: true, appName: true },
    });

/** Id of the most recently verified app of the user, or null if there is none. */
export const findLatestVerifiedId = async (tx: DbTransactionClient, userId: string): Promise<string | null> => {
    const app = await tx.twoFactorApp.findFirst({
        where: { userId, verifiedAt: { not: null } },
        orderBy: { verifiedAt: "desc" },
        select: { id: true },
    });
    return app?.id ?? null;
}

/** Ids of all verified TOTP apps of the user. */
export const findVerifiedIds = async (userId: string, organisationId: string): Promise<string[]> => {
    const apps = await prisma.twoFactorApp.findMany({
        where: {
            userId,
            user: { organisationId },
            verifiedAt: { not: null },
        },
        select: { id: true },
    });
    return apps.map(app => app.id);
}

// ########## CODE ##########
/** Checks a code of an app that is being set up. Does not know about replays: only for the setup. */
export const isTotpCodeValid = (secret: string, code: string): boolean =>
    new TOTP({ secret, digits: TotpConfig.digits, period: TotpConfig.period })
        .validate({ token: code, window: TotpConfig.window }) !== null;

export type LoginTotpResult =
    | { valid: true; step: number; appId: string }
    | { valid: false; reason: "appNotFound" | "appNotVerified" | "wrongCode" | "stepAlreadyUsed" };

/**
 * Checks a TOTP code for a login or a step-up. Read-only: the caller has to store the step with `storeUsedTotpStep`
 * in its transaction, so a step is accepted only once.
 *
 * - the app must belong to the user (and the user's organisation) and must be verified
 * - the code must match a time step t = currentStep + delta (|delta| <= window) with t > app.lastUsedStep
 */
export const verifyLoginTotp = async (organisationId: string, userId: string, appId: string, code: string): Promise<LoginTotpResult> => {
    const app = await prisma.twoFactorApp.findFirst({
        where: {
            id: appId,
            userId,
            user: { organisationId },
        },
        omit: { secret: false },
    });
    if (!app) {
        return { valid: false, reason: "appNotFound" };
    }
    if (!app.verifiedAt) {
        return { valid: false, reason: "appNotVerified" };
    }

    const totp = new TOTP({
        secret: app.secret,
        digits: TotpConfig.digits,
        period: TotpConfig.period,
    });
    const timestamp = Date.now();
    const delta = totp.validate({ token: code, window: TotpConfig.window, timestamp });
    if (delta === null) {
        return { valid: false, reason: "wrongCode" };
    }

    const step = totp.counter({ timestamp }) + delta;
    if (app.lastUsedStep !== null && step <= app.lastUsedStep) {
        return { valid: false, reason: "stepAlreadyUsed" };
    }
    return { valid: true, step, appId: app.id };
}

/**
 * Stores the time step of an accepted code.
 * @returns false if this or a later step is already stored (the same code was used in parallel): the code must be refused
 */
export const storeUsedTotpStep = async (tx: DbTransactionClient, appId: string, userId: string, step: number): Promise<boolean> => {
    const stored = await tx.twoFactorApp.updateMany({
        where: {
            id: appId,
            userId,
            verifiedAt: { not: null },
            OR: [
                { lastUsedStep: null },
                { lastUsedStep: { lt: step } },
            ],
        },
        data: { lastUsedStep: step, lastUsedAt: new Date() },
    });
    return stored.count === 1;
}

// ########## CREATE / VERIFY / DELETE ##########
type CreateTwoFactorAppProps = {
    userId: string;
    appName: string;
    /** shown in the authenticator app */
    label: string;
    issuer: string;
}
/**
 * Creates an unverified app with a new secret.
 * @returns the app id and the otpauth url for the QR code
 */
export const create = async (tx: DbTransactionClient, { userId, appName, label, issuer }: CreateTwoFactorAppProps): Promise<{ appId: string; url: string }> => {
    // Allow a fixed secret in the local and dev environment for testing
    const stage = String(process.env.STAGE).toLowerCase();
    const fixedSecret = (stage === "local" || stage === "dev") && process.env.TEST_2FA_APP_SECRET;
    const totp = new TOTP({
        label,
        issuer,
        digits: TotpConfig.digits,
        period: TotpConfig.period,
        secret: fixedSecret || undefined,
    });
    const app = await tx.twoFactorApp.create({
        data: {
            secret: totp.secret.base32,
            userId,
            appName,
            verifiedAt: null,
        }
    });
    return { appId: app.id, url: totp.toString() };
}

export const markVerified = async (tx: DbTransactionClient, appId: string): Promise<void> => {
    await tx.twoFactorApp.update({
        where: { id: appId },
        data: { verifiedAt: new Date() }
    });
}

export const removeAllUnverified = async (tx: DbTransactionClient, userId: string): Promise<void> => {
    await tx.twoFactorApp.deleteMany({
        where: { userId, verifiedAt: null }
    });
}

/** Deletes one app that was not verified yet. Throws if there is no such app. */
export const removeUnverified = (appId: string, userId: string) =>
    prisma.twoFactorApp.delete({
        where: { id: appId, userId, verifiedAt: null }
    });

export const remove = async (tx: DbTransactionClient, appId: string, userId: string): Promise<void> => {
    await tx.twoFactorApp.delete({ where: { id: appId, userId } });
}
