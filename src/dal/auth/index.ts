"use server";

import { userLogin } from "./login";
import { userLoginMfa } from "./login/mfaStep";
import { resendLoginEmailCode } from "./login/resendEmailCode";
import { userLogout } from "./logout";
import { userLogoutOtherDevices } from "./logoutOtherDevices";
import { addTwoFactorApp, removeUnverifiedTwoFactorApp, verifyTwoFactorAuthApp } from "./mfa/addAuthApp";
import { removeMfaApp } from "./mfa/delete";
import { setDefaultMfaMethod, toggleUserMfa } from "./mfa/update";
import { userChangePassword } from "./password/changePassword";
import { userForcedChangePassword } from "./password/forcedChangePassword";
import { executePasswordReset } from "./passwordReset/executeReset";
import { requestPasswordReset } from "./passwordReset/requestReset";
import { validatePasswordResetToken } from "./passwordReset/validateResetToken";
import { getOwnProfileData } from "./profile/get";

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
    requestPasswordReset,
    executePasswordReset,
    validatePasswordResetToken,
};
