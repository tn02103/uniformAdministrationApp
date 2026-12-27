import dayjs from "@/lib/dayjs";
import { AuthRole } from "@/lib/AuthRoles";
import * as RefreshTokens from "./refreshToken";
import * as Sessions from "./session";

vi.mock('../shared/config', () => ({
    AuthConfig: {
        session: {
            password: { idleDays: 7, absoluteDays: 30 },
            mfa: { idleDays: 30, absoluteDays: 90 },
            adminMaxAbsoluteDays: 30,
        },
    },
}));

describe('session lifetime', () => {
    const now = new Date('2024-01-01T12:00:00.000Z');

    describe('RefreshTokens.getSessionIdleDays', () => {
        it('is 7 days for a password-only login', () => {
            expect(RefreshTokens.getSessionIdleDays(false)).toBe(7);
        });
        it('is 30 days for a login with MFA', () => {
            expect(RefreshTokens.getSessionIdleDays(true)).toBe(30);
        });
    });

    describe('Sessions.calculateAbsoluteEOL', () => {
        it('is 30 days after login for password only', () => {
            expect(Sessions.calculateAbsoluteEOL({ mfaUsed: false, role: AuthRole.user, now }))
                .toEqual(dayjs(now).add(30, 'days').toDate());
        });
        it('is 90 days after login for password + MFA', () => {
            expect(Sessions.calculateAbsoluteEOL({ mfaUsed: true, role: AuthRole.materialManager, now }))
                .toEqual(dayjs(now).add(90, 'days').toDate());
        });
        it('is capped at 30 days for admins, even with MFA', () => {
            expect(Sessions.calculateAbsoluteEOL({ mfaUsed: true, role: AuthRole.admin, now }))
                .toEqual(dayjs(now).add(30, 'days').toDate());
        });
        it('is 30 days for admins without MFA', () => {
            expect(Sessions.calculateAbsoluteEOL({ mfaUsed: false, role: AuthRole.admin, now }))
                .toEqual(dayjs(now).add(30, 'days').toDate());
        });
    });

    describe('RefreshTokens.calculateEOL', () => {
        it('is now + idle timeout while the absolute end of life is further away (password)', () => {
            const absoluteEOL = dayjs(now).add(20, 'days').toDate();
            expect(RefreshTokens.calculateEOL({ mfaUsed: false, absoluteEOL }, now))
                .toEqual(dayjs(now).add(7, 'days').toDate());
        });
        it('is now + idle timeout while the absolute end of life is further away (MFA)', () => {
            const absoluteEOL = dayjs(now).add(60, 'days').toDate();
            expect(RefreshTokens.calculateEOL({ mfaUsed: true, absoluteEOL }, now))
                .toEqual(dayjs(now).add(30, 'days').toDate());
        });
        it('never outlives the absolute end of life', () => {
            const absoluteEOL = dayjs(now).add(2, 'days').toDate();
            expect(RefreshTokens.calculateEOL({ mfaUsed: true, absoluteEOL }, now)).toEqual(absoluteEOL);
        });
        it('does not extend a session past its absolute end of life on later refreshes', () => {
            const login = now;
            const absoluteEOL = Sessions.calculateAbsoluteEOL({ mfaUsed: false, role: AuthRole.user, now: login });
            const day29 = dayjs(login).add(29, 'days').toDate();
            expect(RefreshTokens.calculateEOL({ mfaUsed: false, absoluteEOL }, day29)).toEqual(absoluteEOL);
        });
    });
});
