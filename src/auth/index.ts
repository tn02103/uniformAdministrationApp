/**
 * Server entry point of the auth module: code outside src/auth imports only from here
 * (browser code from "@/auth/client"). Enforced by the no-restricted-imports rule in eslint.config.js.
 *
 * Not a "use server" file: nothing exported here is a callable endpoint. The server actions the
 * browser calls are re-exported from src/dal/auth/index.ts.
 *
 * Code inside src/auth must not import this file (import cycles): it imports its modules directly.
 */
import "server-only";

// ----- workflows -----
export { userLogin } from "./workflows/login/passwordStep";
export { userLoginMfa } from "./workflows/login/mfaStep";
export { resendLoginEmailCode } from "./workflows/login/resendEmailCode";
export { clearStaleAuthCookies, userLogout, userLogoutOtherDevices } from "./workflows/logout";
export { addTwoFactorApp, removeUnverifiedTwoFactorApp, verifyTwoFactorAuthApp } from "./workflows/mfa/addApp";
export { adminGetMfaApps } from "./workflows/mfa/adminGetMfaApps";
export { adminRemoveMfaApp } from "./workflows/mfa/adminRemoveMfaApp";
export { removeMfaApp } from "./workflows/mfa/removeApp";
export { setDefaultMfaMethod, toggleUserMfa } from "./workflows/mfa/settings";
export { userChangePassword } from "./workflows/password/changePassword";
export { userForcedChangePassword } from "./workflows/password/forcedChangePassword";
export { executePasswordReset } from "./workflows/password/executeReset";
export { requestPasswordReset } from "./workflows/password/requestReset";
export { validatePasswordResetToken } from "./workflows/password/validateResetToken";
export { getOwnProfileData } from "./workflows/profile";
export { refreshAccessToken } from "./workflows/refresh/refreshAccessToken";
export { getStepUpMethod, userConfirmStepUp } from "./workflows/stepUp";
export { getValidSessionUser } from "./workflows/validateSession";

// ----- data (only what other server code needs) -----
export { AuditLogs, Devices, Sessions, Users } from "./data";
export type { LoginMfaMethod } from "./data/twoFactorApp";

// ----- shared -----
export { getIronSession } from "./shared/ironSession";
export type { IronSession, IronSessionUser } from "./shared/ironSession";
export { getClientInfo, getIPAddress } from "./shared/request";
export type { UserAgent } from "./shared/request";
export { LogDebugLevel } from "./shared/LogDebugLevel.enum";
