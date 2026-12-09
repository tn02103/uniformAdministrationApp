import { RiskLevel, getUserMFAConfig } from "../helper";

type Get2FARequiredForLoginProps = {
    userId: string;
    riskLevel: RiskLevel;
}

/**
 * Determines if a second factor is required for the login.
 * Trust is never derived from a device's last MFA validation: explicit device trust ("remember device") is handled separately.
 */
export const checkMFARequired = async (props: Get2FARequiredForLoginProps): Promise<{ mfaMethod: string | null }> => {
    const { userId, riskLevel } = props;
    const { enabled, method } = await getUserMFAConfig(userId);
    const mfaMethod = method ?? "email";

    if (riskLevel === RiskLevel.SEVERE) {
        // Always require 2FA on severe risk even if disabled
        return { mfaMethod };
    }

    if (!enabled) {
        return { mfaMethod: null };
    }
    return { mfaMethod };
}
