/**
 * Integration Tests: server-side session validation in genericSAValidator — ticket #509
 *
 * - A revoked session (logout, logout-all, ...) is rejected on the next server action, not only when the access token expires
 * - `changePasswordOnLogin` is enforced from the DB: only the forced change-password action may run,
 *   also when the action is called directly (bypassing the proxy redirect)
 *
 * Mocked:
 *  - next/headers (cookies, headers)
 *  - next/server (userAgent)
 *  - @/auth/shared/ironSession — the access token of "device A": stays set after the DB session was revoked
 *  - @/lib/email/passwordChangedEmail
 */

import { genericSANoDataValidator } from '@/actions/validations';
import { PasswordChangeRequiredException } from '@/errors/CustomException';
import { AuthRole } from '@/lib/AuthRoles';
import { prisma } from '@/lib/db';
import { getIronSession } from '../shared/ironSession';
import { staticData } from '../../../vitest/setup-dal-integration';
import { getHeaderGetMockImplementation, getMockUserAgent } from '../__testHelpers__/mockData';
import { userLogout, userLogoutOtherDevices } from './logout';
import { userChangePassword } from './password/changePassword';
import { userForcedChangePassword } from './password/forcedChangePassword';

vi.mock('next/headers', () => ({
    cookies: vi.fn(async () => ({
        get: vi.fn(),
        set: vi.fn(),
        delete: vi.fn(),
        getAll: vi.fn(() => []),
        has: vi.fn(() => false),
    })),
    headers: vi.fn(async () => ({
        get: getHeaderGetMockImplementation({ ipAddress: '10.75.9.1' }),
    })),
}));

vi.mock('next/server', () => ({
    userAgent: vi.fn(() => getMockUserAgent()),
}));

vi.mock('@/lib/email/passwordChangedEmail', () => ({
    sendPasswordChangedEmail: vi.fn().mockResolvedValue(undefined),
}));

const mockGetIronSession = vi.mocked(getIronSession);

describe('genericSAValidator session validation (#509)', () => {
    const user = {
        id: staticData.ids.userIds[1],
        name: 'Test Verwaltung',
        username: 'test3',
        role: AuthRole.materialManager,
        acronym: staticData.data.organisation.acronym,
        organisationId: staticData.organisationId,
    };
    // valid seeded sessions of userIds[1] (devices 2 and 3)
    const sessionA = staticData.ids.sessionIds[2];
    const sessionB = staticData.ids.sessionIds[3];
    const deviceA = staticData.ids.deviceIds[2];

    /** Access token of device A. Like a real browser it keeps its data, even after the DB session was revoked. */
    const useAccessToken = (sessionId: string, deviceId = deviceA) => {
        const ironSession = {
            user: { ...user },
            sessionId,
            deviceId,
            save: vi.fn().mockResolvedValue(undefined),
            destroy: vi.fn(),
        };
        mockGetIronSession.mockImplementation(async () => ironSession as unknown as Awaited<ReturnType<typeof getIronSession>>);
        return ironSession;
    };

    const expectLoginRedirect = (promise: Promise<unknown>) =>
        expect(promise).rejects.toMatchObject({ digest: expect.stringContaining(';/de/login;') });

    beforeEach(async () => {
        await staticData.resetData();
    });

    afterAll(() => {
        mockGetIronSession.mockReset();
    });

    describe('revoked session', () => {
        it('accepts a request with a valid session', async () => {
            useAccessToken(sessionA);
            await expect(genericSANoDataValidator(AuthRole.user)).resolves.toEqual([user]);
        });

        it('logout on device A: the next action on A fails immediately', async () => {
            useAccessToken(sessionA);
            await userLogout();

            // the access token is still there (mocked destroy), the DB session is not
            useAccessToken(sessionA);
            await expectLoginRedirect(genericSANoDataValidator(AuthRole.user));
        });

        it('logout of other devices on B: the next action on A fails immediately', async () => {
            useAccessToken(sessionB, staticData.ids.deviceIds[3]);
            await userLogoutOtherDevices();

            useAccessToken(sessionA);
            await expectLoginRedirect(genericSANoDataValidator(AuthRole.user));

            // B keeps working
            useAccessToken(sessionB, staticData.ids.deviceIds[3]);
            await expect(genericSANoDataValidator(AuthRole.user)).resolves.toEqual([user]);
        });

        it('writes an INFO audit entry for a request with a revoked session', async () => {
            await prisma.session.update({ where: { id: sessionA }, data: { valid: false } });
            useAccessToken(sessionA);

            await expectLoginRedirect(genericSANoDataValidator(AuthRole.user));

            const entry = await prisma.auditLog.findFirst({
                where: { userId: user.id, action: 'SESSION_VALIDATION' },
                orderBy: { timestamp: 'desc' },
            });
            expect(entry).toMatchObject({ state: 'FAILURE', debugLevel: 1, deviceId: deviceA });
            expect(entry?.details).toContain('revoked session');
        });

        // Bug: the action redirected to /api/auth/end-session, the browser showed that URL and kept the cookies
        it('deletes the access token of a revoked session', async () => {
            await prisma.session.update({ where: { id: sessionA }, data: { valid: false } });
            const ironSession = useAccessToken(sessionA);

            await expectLoginRedirect(genericSANoDataValidator(AuthRole.user));
            expect(ironSession.destroy).toHaveBeenCalledOnce();
        });

        it('redirects to the end-session route when the cookies are read-only (Server Component render)', async () => {
            await prisma.session.update({ where: { id: sessionA }, data: { valid: false } });
            const ironSession = useAccessToken(sessionA);
            ironSession.destroy.mockImplementation(() => { throw new Error('Cookies can only be modified in a Server Action or Route Handler'); });

            await expect(genericSANoDataValidator(AuthRole.user)).rejects.toMatchObject({
                digest: expect.stringContaining(';/api/auth/end-session?locale=de;'),
            });
        });

        it('rejects an access token without a sessionId', async () => {
            const ironSession = useAccessToken(sessionA);
            ironSession.sessionId = undefined as unknown as string;

            await expectLoginRedirect(genericSANoDataValidator(AuthRole.user));
        });

        it('rejects a session of another user', async () => {
            useAccessToken(staticData.ids.sessionIds[0]); // session of userIds[0]
            await expectLoginRedirect(genericSANoDataValidator(AuthRole.user));
        });

        it('rejects requests of a deactivated user (lockout)', async () => {
            await prisma.user.update({ where: { id: user.id }, data: { active: false } });
            useAccessToken(sessionA);

            await expectLoginRedirect(genericSANoDataValidator(AuthRole.user));
        });
    });

    describe('forced password change (changePasswordOnLogin)', () => {
        beforeEach(async () => {
            await prisma.user.update({ where: { id: user.id }, data: { changePasswordOnLogin: true } });
        });

        it('reads the flag from the DB even when the access token does not have it', async () => {
            const ironSession = useAccessToken(sessionA);
            expect(ironSession.user).not.toHaveProperty('changePasswordOnLogin');

            await expect(genericSANoDataValidator(AuthRole.user)).rejects.toBeInstanceOf(PasswordChangeRequiredException);
        });

        it('blocks a direct call of another server action (bypassing the proxy)', async () => {
            useAccessToken(sessionA);

            await expect(userChangePassword({ currentPassword: 'Test!234', newPassword: 'Another!Pass2345' }))
                .rejects.toBeInstanceOf(PasswordChangeRequiredException);
        });

        it('allows the forced change-password action, which clears the flag', async () => {
            useAccessToken(sessionA);

            await expect(userForcedChangePassword({ newPassword: 'Another!Pass2345' })).resolves.toBeUndefined();

            const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
            expect(dbUser.changePasswordOnLogin).toBe(false);

            // afterwards every action works again
            await expect(genericSANoDataValidator(AuthRole.user)).resolves.toEqual([expect.objectContaining({ id: user.id })]);
        });
    });
});
