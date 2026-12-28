"use server";

// The auth server actions the browser calls. Every export here is a public endpoint:
// add only what client components really call; server code imports from "@/auth" instead.
import {
    addTwoFactorApp,
    adminGetMfaApps,
    adminRemoveMfaApp,
    executePasswordReset,
    getOwnProfileData,
    removeMfaApp,
    removeUnverifiedTwoFactorApp,
    requestPasswordReset,
    resendLoginEmailCode,
    setDefaultMfaMethod,
    toggleUserMfa,
    userChangePassword,
    userForcedChangePassword,
    userLogin,
    userLoginMfa,
    userLogout,
    userLogoutOtherDevices,
    verifyTwoFactorAuthApp,
} from "@/auth";

export {
    userLogin,
    userLoginMfa,
    resendLoginEmailCode,
    userLogout,
    userLogoutOtherDevices,
    addTwoFactorApp,
    verifyTwoFactorAuthApp,
    removeUnverifiedTwoFactorApp,
    removeMfaApp,
    setDefaultMfaMethod,
    toggleUserMfa,
    adminGetMfaApps,
    adminRemoveMfaApp,
    userChangePassword,
    userForcedChangePassword,
    getOwnProfileData,
    requestPasswordReset,
    executePasswordReset,
};
