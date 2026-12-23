import { getUserMFAConfig } from "../helper";

type Get2FARequiredForLoginProps = {
    userId: string;
}

/**
 * Determines if a second factor is required for the login.
 * Depends only on the user's / organisation's MFA configuration (#509: no fingerprint risk levels).
 * Trust is never derived from a device's last MFA validation: explicit device trust ("remember device") is handled separately.
 */
export const checkMFARequired = async ({ userId }: Get2FARequiredForLoginProps): Promise<{ mfaMethod: string | null }> => {
    const { enabled, method } = await getUserMFAConfig(userId);
    if (!enabled) {
        return { mfaMethod: null };
    }
    return { mfaMethod: method ?? "email" };
}
