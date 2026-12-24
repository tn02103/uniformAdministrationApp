import { AuthRole } from "@/lib/AuthRoles";
import dayjs from "@/lib/dayjs";
import { AuthConfig } from "../shared/config";

/** Idle timeout of a session in days: depends only on whether the login used a second factor. */
export const getSessionIdleDays = (mfaUsed: boolean): number =>
    mfaUsed ? AuthConfig.session.mfa.idleDays : AuthConfig.session.password.idleDays;

/**
 * Absolute end of life of a new session, fixed at login (Session.absoluteEOL).
 * Password only: 30 days, password + MFA: 90 days, admins capped at 30 days.
 */
export const calculateSessionAbsoluteEOL = ({ mfaUsed, role, now = new Date() }: {
    mfaUsed: boolean;
    role: AuthRole;
    now?: Date;
}): Date => {
    const { password, mfa, adminMaxAbsoluteDays } = AuthConfig.session;
    let days = mfaUsed ? mfa.absoluteDays : password.absoluteDays;
    if (role >= AuthRole.admin) {
        days = Math.min(days, adminMaxAbsoluteDays);
    }
    return dayjs(now).add(days, "days").toDate();
}

/**
 * End of life of a new refresh token of the session: min(absoluteEOL, now + idle timeout).
 * A session is never extended beyond its absoluteEOL.
 */
export const calculateRefreshTokenEOL = (session: { mfaUsed: boolean; absoluteEOL: Date }, now: Date = new Date()): Date => {
    const idleEOL = dayjs(now).add(getSessionIdleDays(session.mfaUsed), "days");
    return idleEOL.isBefore(session.absoluteEOL) ? idleEOL.toDate() : new Date(session.absoluteEOL);
}
