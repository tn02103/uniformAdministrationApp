/**
 * Integration Tests: session lifetime fixed at login and "new login" email — ticket #509
 *
 * | Login             | Idle timeout | Absolute max |
 * |-------------------|--------------|--------------|
 * | Password only     | 7 days       | 30 days      |
 * | Password + MFA    | 30 days      | 90 days      |
 * | Admin role        | same idle    | max 30 days  |
 *
 * Mocked:
 *  - next/headers (cookies, headers) — cookies are backed by an in-memory jar ("the browser")
 *  - next/server (userAgent)
 *  - @/lib/ironSession                — plain object with save/destroy spies
 *  - @/lib/email/*                    — stubbed via resolve.alias in vitest.dal-integration.config.ts
 */

import dayjs from '@/lib/dayjs';
import { prisma } from '@/lib/db';
import { sendNewLoginEmail } from '@/lib/email/newLoginEmail';
import { getIronSession } from '@/lib/ironSession';
import { staticData } from '../../../../vitest/setup-dal-integration';
import { getHeaderGetMockImplementation, getMockUserAgent } from '../__testHelpers__/mockData';
import { resolveLoginContext } from './device';
import { handleSuccessfulLogin } from './handleSuccessfulLogin';
import { Login } from './index';
import { resetUserLoginLimits } from './limits';
import { cookies } from 'next/headers';

// ===== NEXT.JS MOCKS =====
const cookieJar = new Map<string, string>();
const mockHeadersGet = vi.fn();

vi.mock('next/headers', () => ({
    cookies: vi.fn(async () => ({
        get: (name: string) => cookieJar.has(name) ? { name, value: cookieJar.get(name) } : undefined,
        set: (name: string, value: string) => { cookieJar.set(name, value); },
        delete: (opts: string | { name: string }) => { cookieJar.delete(typeof opts === 'string' ? opts : opts.name); },
        getAll: vi.fn(() => []),
        has: (name: string) => cookieJar.has(name),
    })),
    headers: vi.fn(async () => ({
        get: mockHeadersGet,
    })),
}));

vi.mock('next/server', () => ({
    userAgent: vi.fn(() => getMockUserAgent()),
}));

vi.mock('@/lib/email/newLoginEmail', () => ({
    sendNewLoginEmail: vi.fn().mockResolvedValue(undefined),
}));

const mockGetIronSession = vi.mocked(getIronSession);
const mockSendNewLoginEmail = vi.mocked(sendNewLoginEmail);
type MockIronSession = { sessionId?: string, deviceId?: string, save: () => Promise<void>, destroy: () => void };
let ironSession: MockIronSession;

const password = process.env.TEST_USER_PASSWORD ?? "Test!234";
let ipCounter = 0;

/** |a - b| in minutes */
const minutesApart = (a: Date, b: dayjs.Dayjs) => Math.abs(dayjs(a).diff(b, 'minutes'));

describe('Session lifetime fixed at login (#509)', () => {
    const manager = { id: staticData.ids.userIds[1], identifier: 'test3@test.com' }; // role 3
    const admin = { id: staticData.ids.userIds[0], identifier: 'test4@test.com' }; // role 4
    const organisationId = staticData.organisationId;

    const login = (identifier: string) => Login({ organisationId, identifier, password });
    const currentSession = () => prisma.session.findUniqueOrThrow({ where: { id: ironSession.sessionId } });
    const currentRefreshToken = () => prisma.refreshToken.findFirstOrThrow({ where: { sessionId: ironSession.sessionId, status: 'active' } });

    /** Login with a second factor: runs the final login step directly with mfaMethod 'totp' */
    const loginWithMfa = async (userId: string) => {
        const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
        const organisation = await prisma.organisation.findUniqueOrThrow({ where: { id: organisationId } });
        const cookieList = await cookies();
        const userLoginData = await resolveLoginContext({
            cookieList, user, organisation, ipAddress: '10.75.3.250', agent: getMockUserAgent(),
        });
        await handleSuccessfulLogin({ userLoginData, cookieList, mfaMethod: 'totp' });
    };

    beforeAll(async () => {
        await staticData.resetData();
    });

    afterAll(async () => {
        await staticData.cleanup.removeOrganisation();
    });

    beforeEach(async () => {
        vi.clearAllMocks();
        cookieJar.clear();

        ipCounter++;
        mockHeadersGet.mockImplementation(getHeaderGetMockImplementation({ ipAddress: `10.75.3.${ipCounter}` }));

        ironSession = {
            save: vi.fn().mockResolvedValue(undefined),
            destroy: vi.fn(),
        };
        mockGetIronSession.mockImplementation(async () => ironSession as unknown as Awaited<ReturnType<typeof getIronSession>>);

        await prisma.user.updateMany({
            where: { id: { in: [manager.id, admin.id] } },
            data: { twoFAEnabled: false, failedLoginCount: 0 },
        });
        await resetUserLoginLimits(manager.id);
        await resetUserLoginLimits(admin.id);
    });

    describe('lifetime', () => {
        it('password only: 30 days absolute, refresh token ends after the 7 day idle timeout', async () => {
            await expect(login(manager.identifier)).resolves.toEqual({ loginSuccessful: true });

            const session = await currentSession();
            expect(session.mfaUsed).toBe(false);
            expect(minutesApart(session.absoluteEOL, dayjs().add(30, 'days'))).toBeLessThanOrEqual(1);
            expect(minutesApart(session.lastUsedAt, dayjs())).toBeLessThanOrEqual(1);

            const token = await currentRefreshToken();
            expect(minutesApart(token.endOfLife, dayjs().add(7, 'days'))).toBeLessThanOrEqual(1);
        });

        it('password + MFA: 90 days absolute, refresh token ends after the 30 day idle timeout', async () => {
            await loginWithMfa(manager.id);

            const session = await currentSession();
            expect(session.mfaUsed).toBe(true);
            expect(minutesApart(session.absoluteEOL, dayjs().add(90, 'days'))).toBeLessThanOrEqual(1);

            const token = await currentRefreshToken();
            expect(minutesApart(token.endOfLife, dayjs().add(30, 'days'))).toBeLessThanOrEqual(1);
        });

        it('admin with MFA: absolute maximum capped at 30 days, idle timeout unchanged', async () => {
            await loginWithMfa(admin.id);

            const session = await currentSession();
            expect(session.mfaUsed).toBe(true);
            expect(minutesApart(session.absoluteEOL, dayjs().add(30, 'days'))).toBeLessThanOrEqual(1);

            // idle window (30 days) is clamped to the absolute end of life
            const token = await currentRefreshToken();
            expect(token.endOfLife).toEqual(session.absoluteEOL);
        });

        it('every login creates a new session and ends the earlier session of the same browser', async () => {
            await login(manager.identifier);
            const first = await currentSession();

            await login(manager.identifier);
            const second = await currentSession();

            expect(second.id).not.toBe(first.id);
            expect(second.deviceId).toBe(first.deviceId);
            const firstAfter = await prisma.session.findUniqueOrThrow({ where: { id: first.id } });
            expect(firstAfter.valid).toBe(false);
            const activeTokensOfFirst = await prisma.refreshToken.count({ where: { sessionId: first.id, status: 'active' } });
            expect(activeTokensOfFirst).toBe(0);
        });
    });

    describe('"new login" email', () => {
        it('is sent when the login creates a new device', async () => {
            await login(manager.identifier);

            expect(mockSendNewLoginEmail).toHaveBeenCalledTimes(1);
            expect(mockSendNewLoginEmail).toHaveBeenCalledWith(expect.objectContaining({
                userId: manager.id,
                ipAddress: `10.75.3.${ipCounter}`,
                agent: getMockUserAgent(),
                loginAt: expect.any(Date),
            }));
        });

        it('is not sent for a login on a known device', async () => {
            await login(manager.identifier);
            mockSendNewLoginEmail.mockClear();

            await login(manager.identifier);

            expect(mockSendNewLoginEmail).not.toHaveBeenCalled();
        });

        it('logs whether the device is new in the audit entry', async () => {
            await login(manager.identifier);
            await login(manager.identifier);

            const entries = await prisma.auditLog.findMany({
                where: { userId: manager.id, action: 'LOGIN_ATTEMPT', state: 'SUCCESS' },
                orderBy: { timestamp: 'desc' },
                take: 2,
            });
            expect(entries[0].details).toContain('new device: no');
            expect(entries[1].details).toContain('new device: yes');
        });
    });
});
