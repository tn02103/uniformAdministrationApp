import dayjs from "@/lib/dayjs";
import { AuthRole } from "@/lib/AuthRoles";
import { calculateRefreshTokenEOL, getSessionIdleDays } from "./refreshToken";
import { calculateSessionAbsoluteEOL } from "./session";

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

    describe('getSessionIdleDays', () => {
        it('is 7 days for a password-only login', () => {
            expect(getSessionIdleDays(false)).toBe(7);
        });
        it('is 30 days for a login with MFA', () => {
            expect(getSessionIdleDays(true)).toBe(30);
        });
    });

    describe('calculateSessionAbsoluteEOL', () => {
        it('is 30 days after login for password only', () => {
            expect(calculateSessionAbsoluteEOL({ mfaUsed: false, role: AuthRole.user, now }))
                .toEqual(dayjs(now).add(30, 'days').toDate());
        });
        it('is 90 days after login for password + MFA', () => {
            expect(calculateSessionAbsoluteEOL({ mfaUsed: true, role: AuthRole.materialManager, now }))
                .toEqual(dayjs(now).add(90, 'days').toDate());
        });
        it('is capped at 30 days for admins, even with MFA', () => {
            expect(calculateSessionAbsoluteEOL({ mfaUsed: true, role: AuthRole.admin, now }))
                .toEqual(dayjs(now).add(30, 'days').toDate());
        });
        it('is 30 days for admins without MFA', () => {
            expect(calculateSessionAbsoluteEOL({ mfaUsed: false, role: AuthRole.admin, now }))
                .toEqual(dayjs(now).add(30, 'days').toDate());
        });
    });

    describe('calculateRefreshTokenEOL', () => {
        it('is now + idle timeout while the absolute end of life is further away (password)', () => {
            const absoluteEOL = dayjs(now).add(20, 'days').toDate();
            expect(calculateRefreshTokenEOL({ mfaUsed: false, absoluteEOL }, now))
                .toEqual(dayjs(now).add(7, 'days').toDate());
        });
        it('is now + idle timeout while the absolute end of life is further away (MFA)', () => {
            const absoluteEOL = dayjs(now).add(60, 'days').toDate();
            expect(calculateRefreshTokenEOL({ mfaUsed: true, absoluteEOL }, now))
                .toEqual(dayjs(now).add(30, 'days').toDate());
        });
        it('never outlives the absolute end of life', () => {
            const absoluteEOL = dayjs(now).add(2, 'days').toDate();
            expect(calculateRefreshTokenEOL({ mfaUsed: true, absoluteEOL }, now)).toEqual(absoluteEOL);
        });
        it('does not extend a session past its absolute end of life on later refreshes', () => {
            const login = now;
            const absoluteEOL = calculateSessionAbsoluteEOL({ mfaUsed: false, role: AuthRole.user, now: login });
            const day29 = dayjs(login).add(29, 'days').toDate();
            expect(calculateRefreshTokenEOL({ mfaUsed: false, absoluteEOL }, day29)).toEqual(absoluteEOL);
        });
    });
});
