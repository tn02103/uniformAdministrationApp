import { prisma } from "@/lib/db";
import { TOTP } from "otpauth";

export const TotpConfig = {
    digits: 6,
    period: 30,
    /** accepted time steps before and after the current one */
    window: 1,
} as const;

export type LoginTotpResult =
    | { valid: true; step: number; appId: string }
    | { valid: false; reason: "appNotFound" | "appNotVerified" | "wrongCode" | "stepAlreadyUsed" };

/**
 * Checks a TOTP code for a login. Read-only: the caller has to store `step` as `TwoFactorApp.lastUsedStep`
 * with a conditional update (`lastUsedStep < step`) in the login transaction, so a step is accepted only once.
 *
 * - the app must belong to the user (and the user's organisation) and must be verified
 * - the code must match a time step t = currentStep + delta (|delta| <= window) with t > app.lastUsedStep
 */
export const __unsecuredVerifyLoginTotp = async (organisationId: string, userId: string, appId: string, code: string): Promise<LoginTotpResult> => {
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
