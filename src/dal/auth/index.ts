"use server";

import { add, removeUnverified, verify } from "./mfa/addAuthApp";
import { removeMfaApp as _removeMfaApp } from "./mfa/delete";
import { setDefaultMfaMethod as _setDefaultMfaMethod, toggleUserMfa as _toggleUserMfa } from "./mfa/update";
import { Login } from "./login";
import { LoginMfa } from "./login/mfaStep";
import { ResendLoginEmailCode } from "./login/resendEmailCode";
import { logout } from "./logout";
import { logoutOtherDevices } from "./logoutOtherDevices";
import { changePassword } from "./password/changePassword";
import { forcedChangePassword as _forcedChangePassword } from "./password/forcedChangePassword";
import { getOwnProfileData as getProfileData } from "./profile/get";
import { executePasswordReset as execPwReset } from "./passwordReset/executeReset";
import { requestPasswordReset as rqPwReset } from "./passwordReset/requestReset";
import { validatePasswordResetToken as validatePwResetToken } from "./passwordReset/validateResetToken";

export const userLogin = Login;
export const userLoginMfa = LoginMfa;
export const resendLoginEmailCode = ResendLoginEmailCode;
export const userLogout = logout;
export const userLogoutOtherDevices = logoutOtherDevices;

export const addTwoFactorApp = add;
export const verifyTwoFactorAuthApp = verify;
export const removeUnverifiedTwoFactorApp = removeUnverified;
export const removeMfaApp = _removeMfaApp;
export const setDefaultMfaMethod = _setDefaultMfaMethod;
export const toggleUserMfa = _toggleUserMfa;
export const userChangePassword = changePassword;
export const userForcedChangePassword = _forcedChangePassword;

export const getOwnProfileData = getProfileData;

export const requestPasswordReset = rqPwReset;
export const executePasswordReset = execPwReset;
export const validatePasswordResetToken = validatePwResetToken;
