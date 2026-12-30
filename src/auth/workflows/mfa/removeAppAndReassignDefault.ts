import type { DbTransactionClient } from "@/lib/db";
import { TwoFactorApps, Users } from "../../data";

type RemoveAppProps = {
    appId: string;
    userId: string;
    organisationId: string;
}

/**
 * Deletes a TOTP app of the user. If it was the default MFA method, the most recently verified remaining app
 * becomes the default, or `"email"` if there is none.
 * Shared by the user action and the admin action, which check before that the app belongs to the user.
 */
export const removeAppAndReassignDefault = async (tx: DbTransactionClient, { appId, userId, organisationId }: RemoveAppProps): Promise<void> => {
    const defaultMethod = await Users.getDefaultMfaMethod(tx, userId, organisationId);
    await TwoFactorApps.remove(tx, appId, userId);

    if (defaultMethod === appId) {
        const default2FAMethod = await TwoFactorApps.findLatestVerifiedId(tx, userId) ?? "email";
        await Users.updateMfaSettings(userId, organisationId, { default2FAMethod }, tx);
    }
}
