import { prisma } from "@/lib/db";
import { LogDebugLevel } from "./LogDebugLevel.enum";
import { UserAgent } from "./request";

export type SecurityActionTypes = "LOGIN_ATTEMPT" | "LOGIN_MFA_CHALLENGE" | "LOGIN_MFA_VERIFY" | "LOGIN_MFA_RESEND_CODE"
    | "REFRESH_ACCESS_TOKEN" | "LOGOUT" | "CREATE_2FA_APP"
    | "VERIFY_2FA_APP" | "REMOVE_2FA_APP" | "SET_DEFAULT_2FA_METHOD" | "TOGGLE_2FA" | "CHANGE_PASSWORD" | "FORCED_CHANGE_PASSWORD" | "PASSWORD_RESET_REQUEST" | "PASSWORD_RESET_EXECUTE"
    | "PASSWORD_RESET_VALIDATE" | "ADMIN_PASSWORD_RESET" | "LOGOUT_OTHER_DEVICES" | "ADMIN_LOGOUT_ALL_DEVICES" | "SESSION_VALIDATION";

type LogSecurityAuditEntryData = {
    action: SecurityActionTypes;
    debugLevel: LogDebugLevel;
    userId?: string;
    deviceId?: string;
    organisationId?: string;
    success: boolean;
    ipAddress: string;
    userAgent: UserAgent;
    details: string;
}

/**
 * Writes one entry of the security audit log (login, MFA, refresh, logout, password and 2FA changes, ...).
 * `success: false` entries are failures; `debugLevel` rates how suspicious the event is.
 */
export const logSecurityAuditEntry = async (data: LogSecurityAuditEntryData) => {
    const { userId, organisationId, success, ipAddress, details, action, deviceId, debugLevel } = data;
    const userAgent = JSON.stringify(data.userAgent);

    await prisma.auditLog.create({
        data: {
            debugLevel: debugLevel.valueOf(),
            userId,
            deviceId,
            details,
            organisationId,
            ipAddress,
            userAgent,
            action,
            state: success ? "SUCCESS" : "FAILURE",
            entity: "",
        }
    });
}
