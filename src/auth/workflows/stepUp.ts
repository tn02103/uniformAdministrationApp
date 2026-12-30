import { genericSAValidator } from "@/actions/validations";
import type { StepUpMethod } from "@/errors/StepUpRequiredException";
import { AuthRole } from "@/lib/AuthRoles";
import dayjs from "@/lib/dayjs";
import { StepUpInput, StepUpSchema } from "@/zod/auth";
import { compare } from "bcrypt";
import { AuthConfig } from "../shared/config";
import * as Limits from "../shared/limits";
import { LogDebugLevel } from "../shared/LogDebugLevel.enum";
import { getClientInfo } from "../shared/request";
import { AccessTokens, AuditLogs, Db, Sessions, TwoFactorApps, Users } from "../data";

export type StepUpResult =
    | { success: true }
    | { error: { formElement: "credential"; message: string } };

/** End of a confirmation made at `now` (Session.elevatedSessionTill) */
export const calculateElevatedTill = (now: Date): Date =>
    dayjs(now).add(AuthConfig.stepUp.validMinutes, "minutes").toDate();

/** TOTP for a user with a verified app, otherwise the password. */
const toMethod = (verifiedAppIds: string[]): StepUpMethod => verifiedAppIds.length > 0 ? "totp" : "password";

/** How the user has to confirm. Decided by the server, never by the client. */
export const getStepUpMethod = async (userId: string, organisationId: string): Promise<StepUpMethod> => {
    return toMethod(await TwoFactorApps.findVerifiedIds(userId, organisationId));
}

/** Confirms the session if the code matches one of the user's apps. The time step is stored, so a code works only once. */
const confirmWithTotp = async (appIds: string[], code: string, userId: string, organisationId: string, sessionId: string, elevatedTill: Date): Promise<boolean> => {
    for (const appId of appIds) {
        const result = await TwoFactorApps.verifyLoginTotp(organisationId, userId, appId, code);
        if (!result.valid) continue;

        return Db.transaction(async (tx) => {
            if (!await TwoFactorApps.storeUsedTotpStep(tx, appId, userId, result.step)) {
                return false; // the same code was used in parallel
            }
            await Sessions.elevate(tx, sessionId, userId, elevatedTill);
            return true;
        });
    }
    return false;
}

const confirmWithPassword = async (password: string, userId: string, sessionId: string, elevatedTill: Date): Promise<boolean> => {
    const passwordHash = await Users.getPasswordHash(userId);
    if (!passwordHash || !await compare(password, passwordHash)) {
        return false;
    }
    await Db.transaction((tx) => Sessions.elevate(tx, sessionId, userId, elevatedTill));
    return true;
}

/**
 * Step-up re-authentication (#824): confirms the identity of the logged-in user again. Afterwards actions with
 * `requireStepUp` work in this session for `AuthConfig.stepUp.validMinutes`. Never extends the session itself.
 *
 * Failed attempts are limited per user (`Limits.StepUp`), but do not count towards the account lockout (#512):
 * someone with a stolen session must not be able to lock the owner out.
 *
 * @param data - `credential`: TOTP code if the user has a verified app, otherwise the password.
 * @returns `{ success: true }`, or a form error on `credential` (wrong credential or too many attempts).
 */
export const userConfirmStepUp = async (data: StepUpInput): Promise<StepUpResult> => {
    const [{ id: userId, organisationId }, { credential }] = await genericSAValidator(AuthRole.user, data, StepUpSchema);
    const { sessionId, deviceId } = await AccessTokens.read();
    if (!sessionId) {
        throw new Error("Current session has no session id");
    }

    const { logData } = await getClientInfo();
    const logStepUp = (success: boolean, debugLevel: LogDebugLevel, details: string) => AuditLogs.logSecurityEntry({
        ...logData,
        action: "STEP_UP",
        userId,
        organisationId,
        deviceId,
        success,
        debugLevel,
        details,
    });

    // Consumed before the check, so parallel guesses cannot exceed the limit. A success clears the counter.
    const limit = await Limits.StepUp.consume(userId);
    if (!limit.allowed) {
        if (limit.firstHit) {
            await logStepUp(false, LogDebugLevel.WARNING, "Step-up blocked: too many failed attempts");
        }
        return { error: { formElement: "credential", message: "custom.auth.stepUp.tooManyRequests" } };
    }

    const appIds = await TwoFactorApps.findVerifiedIds(userId, organisationId);
    const method = toMethod(appIds);
    const elevatedTill = calculateElevatedTill(new Date());
    const confirmed = method === "totp"
        ? await confirmWithTotp(appIds, credential, userId, organisationId, sessionId, elevatedTill)
        : await confirmWithPassword(credential, userId, sessionId, elevatedTill);

    if (!confirmed) {
        await logStepUp(false, LogDebugLevel.INFO, `Step-up failed: wrong credential (method: ${method})`);
        return { error: { formElement: "credential", message: `custom.auth.stepUp.${method}Invalid` } };
    }

    await Limits.StepUp.reset(userId);
    await logStepUp(true, LogDebugLevel.INFO, `Step-up successful (method: ${method})`);
    return { success: true };
};
