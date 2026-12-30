"use server";

// The auth server actions the browser calls. Every export here is a public endpoint:
// add only what client components really call; server code imports from "@/auth" instead.
// Constants instead of `export { ... }`: Turbopack drops plain re-exports from the bundle of some pages, the action
// then fails there with "Cannot read properties of undefined (reading 'apply')".
import * as Auth from "@/auth";

export const userLogin = Auth.userLogin;
export const userLoginMfa = Auth.userLoginMfa;
export const resendLoginEmailCode = Auth.resendLoginEmailCode;
export const userLogout = Auth.userLogout;
export const userLogoutOtherDevices = Auth.userLogoutOtherDevices;
export const addTwoFactorApp = Auth.addTwoFactorApp;
export const verifyTwoFactorAuthApp = Auth.verifyTwoFactorAuthApp;
export const removeUnverifiedTwoFactorApp = Auth.removeUnverifiedTwoFactorApp;
export const removeMfaApp = Auth.removeMfaApp;
export const setDefaultMfaMethod = Auth.setDefaultMfaMethod;
export const toggleUserMfa = Auth.toggleUserMfa;
export const adminGetMfaApps = Auth.adminGetMfaApps;
export const adminRemoveMfaApp = Auth.adminRemoveMfaApp;
export const userChangePassword = Auth.userChangePassword;
export const userForcedChangePassword = Auth.userForcedChangePassword;
export const userConfirmStepUp = Auth.userConfirmStepUp;
export const getOwnProfileData = Auth.getOwnProfileData;
export const requestPasswordReset = Auth.requestPasswordReset;
export const executePasswordReset = Auth.executePasswordReset;
