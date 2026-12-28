import { prisma } from "@/lib/db";
import { LogDebugLevel } from "../shared/LogDebugLevel.enum";
import type { UserAgent } from "../shared/request";

// ########## SECURITY ACTIONS ##########
// Stored as plain strings in `AuditLog.action` (VarChar): a new action needs no migration, only an entry in its group.

const LOGIN_ACTIONS = [
    "LOGIN_ATTEMPT", "LOGIN_MFA_CHALLENGE", "LOGIN_MFA_VERIFY", "LOGIN_MFA_RESEND_CODE",
] as const;
const SESSION_ACTIONS = [
    "REFRESH_ACCESS_TOKEN", "SESSION_VALIDATION", "LOGOUT", "LOGOUT_OTHER_DEVICES",
] as const;
const PASSWORD_ACTIONS = [
    "CHANGE_PASSWORD", "FORCED_CHANGE_PASSWORD",
    "PASSWORD_RESET_REQUEST", "PASSWORD_RESET_VALIDATE", "PASSWORD_RESET_EXECUTE",
] as const;
const MFA_ACTIONS = [
    "CREATE_2FA_APP", "VERIFY_2FA_APP", "REMOVE_2FA_APP", "SET_DEFAULT_2FA_METHOD", "TOGGLE_2FA",
] as const;
const DEVICE_ACTIONS = [
    "REMOVE_DEVICE",
] as const;
const ADMIN_ACTIONS = [
    "ADMIN_PASSWORD_RESET", "ADMIN_LOGOUT_ALL_DEVICES",
] as const;

export type LoginAction = typeof LOGIN_ACTIONS[number];
export type SessionAction = typeof SESSION_ACTIONS[number];
export type PasswordAction = typeof PASSWORD_ACTIONS[number];
export type MfaAction = typeof MFA_ACTIONS[number];
export type DeviceAction = typeof DEVICE_ACTIONS[number];
export type AdminAction = typeof ADMIN_ACTIONS[number];

/** Every action of the security audit log, e.g. for a Zod schema (`z.enum(SECURITY_ACTIONS)`) or a filter */
export const SECURITY_ACTIONS = [
    ...LOGIN_ACTIONS, ...SESSION_ACTIONS, ...PASSWORD_ACTIONS, ...MFA_ACTIONS, ...DEVICE_ACTIONS, ...ADMIN_ACTIONS,
] as const;
export type SecurityAction = typeof SECURITY_ACTIONS[number];

// ########## WRITE ##########
type LogSecurityAuditEntryData = {
    action: SecurityAction;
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
 *
 * Never throws: the audit log is a record only (no check reads it), so a failed write is logged and must not
 * change the response. Await it by default (order, tests); `void` it where the response must not wait.
 */
export const logSecurityEntry = async (data: LogSecurityAuditEntryData): Promise<void> => {
    const { userId, organisationId, success, ipAddress, details, action, deviceId, debugLevel } = data;

    try {
        await prisma.auditLog.create({
            data: {
                debugLevel: debugLevel.valueOf(),
                userId,
                deviceId,
                details,
                organisationId,
                ipAddress,
                userAgent: JSON.stringify(data.userAgent),
                action,
                state: success ? "SUCCESS" : "FAILURE",
                entity: "",
            }
        });
    } catch (error) {
        console.error("logSecurityEntry: failed to write the audit entry", { action, userId, error });
    }
}
