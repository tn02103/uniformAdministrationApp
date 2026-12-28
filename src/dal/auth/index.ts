"use server";

// The auth server actions the browser calls. Every export here is a public endpoint:
// add only what client components really call; server code imports from "@/auth" instead.
import {
    addTwoFactorApp,
    executePasswordReset,
    getOwnProfileData,
    removeDevice,
    removeMfaApp,
    removeUnverifiedTwoFactorApp,
    renameDevice,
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
    userChangePassword,
    userForcedChangePassword,
    getOwnProfileData,
    renameDevice,
    removeDevice,
    requestPasswordReset,
    executePasswordReset,
};
