/**
 * Integration Tests: devices are bound to the tuple (browser, user) — ticket #752
 *
 * Runs the real Login / logout flow against the database.
 *
 * Mocked:
 *  - next/headers (cookies, headers) — cookies are backed by an in-memory jar ("the browser")
 *  - next/server (userAgent)
 *  - @/auth/shared/ironSession                — plain object with save/destroy spies
 *  - @/lib/email/*                    — stubbed via resolve.alias in vitest.dal-integration.config.ts
 */

import { prisma } from '@/lib/db';
import { sendNewLoginEmail } from '@/lib/email/newLoginEmail';
import { getIronSession } from '../../shared/ironSession';
import { userAgent } from 'next/server';
import { randomUUID } from 'crypto';
import { staticData } from '../../../../vitest/setup-dal-integration';
import { getHeaderGetMockImplementation, getMockUserAgent, mockUserAgentVariants } from '../../__testHelpers__/mockData';
import { AuthConfig } from '../../shared/config';
import { generateSecret, sha256Hash } from '../../shared/crypto';
import type { DeviceIdsCookie, DeviceIdsCookieAccount } from '../../data/device';
import { userLogout } from '../logout';
import { userLogin } from './passwordStep';
import * as Limits from '../../shared/limits';
import { userLoginMfa } from './mfaStep';

// ===== NEXT.JS MOCKS =====
/** Cookie jar of the simulated browser */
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

// all email modules resolve to one stub file (vitest.dal-integration.config.ts): keep its other stubs
vi.mock('@/lib/email/newLoginEmail', async (importOriginal) => ({
    ...await importOriginal<object>(),
    sendNewLoginEmail: vi.fn().mockResolvedValue(undefined),
}));
const mockSendNewLoginEmail = vi.mocked(sendNewLoginEmail);
const mockUserAgent = vi.mocked(userAgent);

// ===== IRON SESSION MOCK =====
const mockGetIronSession = vi.mocked(getIronSession);
type MockIronSession = { user?: { id: string }, sessionId?: string, deviceId?: string, save: () => Promise<void>, destroy: () => void };
let ironSession: MockIronSession;

const password = process.env.TEST_USER_PASSWORD ?? "Test!234";
let ipCounter = 0;

describe('Device binding to (browser, user)', () => {
    const userA = { id: staticData.ids.userIds[1], identifier: 'test3@test.com' };
    const userB = { id: staticData.ids.userIds[2], identifier: 'test2@test.com' };
    const organisationId = staticData.organisationId;

    const login = (identifier: string) => userLogin({ organisationId, identifier, password });

    const getCookie = (): DeviceIdsCookie => JSON.parse(cookieJar.get(AuthConfig.deviceCookie)!);
    const getAccount = (userId: string): DeviceIdsCookieAccount | undefined => {
        const cookie = getCookie();
        return [cookie.lastUsed, ...cookie.otherAccounts].find(a => a.userId === userId);
    };
    const setCookie = (cookie: DeviceIdsCookie) => cookieJar.set(AuthConfig.deviceCookie, JSON.stringify(cookie));
    const countDevices = (userId: string) => prisma.device.count({ where: { userId } });

    beforeAll(async () => {
        await staticData.resetData();
    });

    afterAll(async () => {
        await staticData.cleanup.removeOrganisation();
    });

    beforeEach(async () => {
        vi.clearAllMocks();
        cookieJar.clear();

        // new IP per test: isolates the module-level login rate limiter
        ipCounter++;
        mockHeadersGet.mockImplementation(getHeaderGetMockImplementation({ ipAddress: `10.75.2.${ipCounter}` }));

        ironSession = {
            save: vi.fn().mockResolvedValue(undefined),
            destroy: vi.fn(),
        };
        mockGetIronSession.mockImplementation(async () => ironSession as unknown as Awaited<ReturnType<typeof getIronSession>>);

        await prisma.user.updateMany({
            where: { id: { in: [userA.id, userB.id] } },
            data: { twoFAEnabled: false, failedLoginCount: 0 },
        });
        await Limits.resetUserLoginLimits(userA.id);
        await Limits.resetUserLoginLimits(userB.id);
    });

    it('registers a new device with a hashed device secret on the first login', async () => {
        const devicesBefore = await countDevices(userA.id);

        const result = await login(userA.identifier);
        expect(result).toEqual({ loginSuccessful: true });

        const account = getAccount(userA.id)!;
        expect(account).toBeDefined();
        expect(account.organisationId).toBe(organisationId);
        expect(account.deviceSecret).toMatch(/^[A-Za-z0-9_-]{43}$/);

        const device = await prisma.device.findUniqueOrThrow({ where: { id: account.deviceId }, omit: { secretHash: false } });
        expect(device.userId).toBe(userA.id);
        expect(device.secretHash).toBe(sha256Hash(account.deviceSecret));
        expect(device.secretHash).not.toContain(account.deviceSecret);
        expect(await countDevices(userA.id)).toBe(devicesBefore + 1);

        const session = await prisma.session.findUniqueOrThrow({ where: { id: ironSession.sessionId } });
        expect(session.userId).toBe(userA.id);
        expect(session.deviceId).toBe(device.id);
    });

    it('reuses the device when deviceId, userId and secret match', async () => {
        await login(userA.identifier);
        const first = getAccount(userA.id)!;
        const devicesAfterFirst = await countDevices(userA.id);

        await login(userA.identifier);
        const second = getAccount(userA.id)!;

        expect(second.deviceId).toBe(first.deviceId);
        expect(second.deviceSecret).toBe(first.deviceSecret);
        expect(await countDevices(userA.id)).toBe(devicesAfterFirst);
    });

    it('a new login on the device revokes the previous token family (NEW_LOGIN) and ends its session', async () => {
        await login(userA.identifier);
        const firstSessionId = ironSession.sessionId!;

        await login(userA.identifier);

        const previous = await prisma.refreshToken.findMany({ where: { sessionId: firstSessionId } });
        expect(previous).toHaveLength(1);
        expect(previous[0]).toMatchObject({ status: "revoked", revokedReason: "NEW_LOGIN" });
        expect(previous[0].revokedAt).not.toBeNull();
        expect((await prisma.session.findUniqueOrThrow({ where: { id: firstSessionId } })).valid).toBe(false);
        expect(await prisma.refreshToken.count({ where: { sessionId: ironSession.sessionId, status: "active" } })).toBe(1);
    });

    it('shared browser: user B gets an own device and user A keeps theirs', async () => {
        await login(userA.identifier);
        const accountA = getAccount(userA.id)!;

        const result = await login(userB.identifier);
        expect(result).toEqual({ loginSuccessful: true });

        const accountB = getAccount(userB.id)!;
        expect(accountB.deviceId).not.toBe(accountA.deviceId);
        expect(getCookie().lastUsed.userId).toBe(userB.id);
        // A's entry is still in the cookie and unchanged
        expect(getAccount(userA.id)).toMatchObject({ deviceId: accountA.deviceId, deviceSecret: accountA.deviceSecret });

        const deviceB = await prisma.device.findUniqueOrThrow({ where: { id: accountB.deviceId }, include: { sessions: true } });
        expect(deviceB.userId).toBe(userB.id);
        expect(deviceB.sessions.every(s => s.userId === userB.id)).toBe(true);

        // no session or token of B ends up on A's device
        expect(await prisma.session.count({ where: { deviceId: accountA.deviceId, userId: userB.id } })).toBe(0);
        expect(await prisma.refreshToken.count({ where: { deviceId: accountA.deviceId, userId: userB.id } })).toBe(0);
    });

    it("user B does not inherit user A's MFA validation", async () => {
        await login(userA.identifier);
        const accountA = getAccount(userA.id)!;
        // A validated MFA on this device just now
        await prisma.device.update({ where: { id: accountA.deviceId }, data: { lastMFAAt: new Date(), lastUsedMFAType: 'email' } });
        await prisma.user.update({ where: { id: userB.id }, data: { twoFAEnabled: true } });

        const result = await login(userB.identifier);
        expect(result).toEqual({ loginSuccessful: false, exceptionType: "TwoFactorRequired", methods: [{ id: "email", type: "email" }] });

        // no device is created before the login is complete (#755)
        expect(getAccount(userB.id)).toBeUndefined();
        expect(await prisma.loginChallenge.count({ where: { userId: userB.id, consumedAt: null } })).toBeGreaterThan(0);
    });

    it('shared browser: a login of user B that stops at MFA does not replace user A as lastUsed', async () => {
        await login(userA.identifier);
        const accountA = getAccount(userA.id)!;
        await prisma.user.update({ where: { id: userB.id }, data: { twoFAEnabled: true } });

        const result = await login(userB.identifier);
        expect(result).toMatchObject({ loginSuccessful: false, exceptionType: "TwoFactorRequired" });

        // the refresh flow reads lastUsed: A must stay logged in; B has no device yet
        expect(getCookie().lastUsed).toEqual(accountA);
        expect(getAccount(userB.id)).toBeUndefined();

        // completing the MFA step creates B's device and makes it lastUsed. Only the code hash is stored,
        // so the test replaces it with the hash of a known code.
        const challenge = await prisma.loginChallenge.findFirstOrThrow({ where: { userId: userB.id, consumedAt: null, burnedAt: null }, orderBy: { createdAt: "desc" } });
        await prisma.loginChallenge.update({ where: { id: challenge.id }, data: { codeHash: sha256Hash("123456") } });
        const mfaResult = await userLoginMfa({ method: "email", code: "123456" });
        expect(mfaResult).toEqual({ loginSuccessful: true });

        const accountB = getAccount(userB.id)!;
        expect(accountB.deviceId).not.toBe(accountA.deviceId);
        expect(getCookie().lastUsed).toMatchObject({ userId: userB.id, deviceId: accountB.deviceId });
        expect(getAccount(userA.id)).toMatchObject({ deviceId: accountA.deviceId, deviceSecret: accountA.deviceSecret });
    });

    it('never skips MFA based on Device.lastMFAAt', async () => {
        await login(userA.identifier);
        const accountA = getAccount(userA.id)!;
        await prisma.device.update({ where: { id: accountA.deviceId }, data: { lastMFAAt: new Date(), lastUsedMFAType: 'email' } });
        await prisma.user.update({ where: { id: userA.id }, data: { twoFAEnabled: true } });

        const result = await login(userA.identifier);
        expect(result).toMatchObject({ loginSuccessful: false, exceptionType: "TwoFactorRequired" });
        // the known device is only resolved, not changed
        expect(getAccount(userA.id)).toEqual(accountA);
    });

    it.each([
        ['forged deviceId (device of another user)', 'foreignDevice'],
        ['correct deviceId but wrong secret', 'wrongSecret'],
    ] as const)('treats a %s as unknown device', async (_, variant) => {
        await login(userA.identifier);
        const accountA = getAccount(userA.id)!;
        await login(userB.identifier);
        const accountB = getAccount(userB.id)!;

        const forgedB: DeviceIdsCookieAccount = variant === 'foreignDevice'
            ? { ...accountB, deviceId: accountA.deviceId, deviceSecret: accountA.deviceSecret }
            : { ...accountB, deviceSecret: generateSecret() };
        setCookie({ lastUsed: forgedB, otherAccounts: [accountA] });
        const devicesOfA = await countDevices(userA.id);
        const devicesOfB = await countDevices(userB.id);

        const result = await login(userB.identifier);
        expect(result).toEqual({ loginSuccessful: true });

        const newAccountB = getAccount(userB.id)!;
        expect(newAccountB.deviceId).not.toBe(accountA.deviceId);
        expect(newAccountB.deviceId).not.toBe(accountB.deviceId);
        expect(await countDevices(userB.id)).toBe(devicesOfB + 1);
        expect(await countDevices(userA.id)).toBe(devicesOfA);

        const deviceA = await prisma.device.findUniqueOrThrow({ where: { id: accountA.deviceId }, include: { sessions: true } });
        expect(deviceA.sessions.every(s => s.userId === userA.id)).toBe(true);
    });

    it.each([
        ['invalid json', '{not-json'],
        ['legacy cookie format', JSON.stringify({
            lastUsed: { deviceId: randomUUID(), organisationId: staticData.organisationId, lastUsedAt: new Date().toISOString() },
            otherAccounts: [],
        })],
    ])('treats a malformed device cookie (%s) as no device', async (_, value) => {
        cookieJar.set(AuthConfig.deviceCookie, value);
        const devicesBefore = await countDevices(userA.id);

        const result = await login(userA.identifier);
        expect(result).toEqual({ loginSuccessful: true });
        expect(await countDevices(userA.id)).toBe(devicesBefore + 1);
        expect(getAccount(userA.id)).toBeDefined();
    });

    describe('client family (browser / OS name) of a known device', () => {
        it('treats a known device cookie used from a different browser / OS as a new device', async () => {
            await login(userA.identifier);
            const original = getAccount(userA.id)!;
            const originalSessionId = ironSession.sessionId;
            mockSendNewLoginEmail.mockClear();

            // the cookies of the Chrome / Windows browser are used by Firefox / Android
            mockUserAgent.mockReturnValue(mockUserAgentVariants.firefoxMobile);
            const result = await login(userA.identifier);
            expect(result).toEqual({ loginSuccessful: true });

            const current = getAccount(userA.id)!;
            expect(current.deviceId).not.toBe(original.deviceId);
            expect(current.deviceSecret).not.toBe(original.deviceSecret);
            expect(mockSendNewLoginEmail).toHaveBeenCalledTimes(1);

            // the new device and session carry the new client; the original device is left untouched
            const newDevice = await prisma.device.findUniqueOrThrow({ where: { id: current.deviceId } });
            expect(JSON.parse(newDevice.userAgent).browser.name).toBe('Firefox');
            const originalDevice = await prisma.device.findUniqueOrThrow({ where: { id: original.deviceId } });
            expect(originalDevice.valid).toBe(true);
            expect(JSON.parse(originalDevice.userAgent).browser.name).toBe('Chrome');
            expect((await prisma.session.findUniqueOrThrow({ where: { id: originalSessionId } })).valid).toBe(true);

            const auditLog = await prisma.auditLog.findFirstOrThrow({
                where: { userId: userA.id, deviceId: current.deviceId, action: 'LOGIN_ATTEMPT', state: 'SUCCESS' },
                orderBy: { timestamp: 'desc' },
            });
            expect(auditLog.details).toContain('different browser or OS');
            expect(auditLog.debugLevel).toBe(2); // WARNING
        });

        it('reuses the device after a browser and OS version update', async () => {
            await login(userA.identifier);
            const original = getAccount(userA.id)!;
            mockSendNewLoginEmail.mockClear();

            mockUserAgent.mockReturnValue(getMockUserAgent({
                browser: { name: 'Chrome', version: '131', major: '131' },
                os: { name: 'Windows', version: '11' },
            }));
            await login(userA.identifier);

            expect(getAccount(userA.id)!.deviceId).toBe(original.deviceId);
            expect(mockSendNewLoginEmail).not.toHaveBeenCalled();

            const auditLog = await prisma.auditLog.findFirstOrThrow({
                where: { userId: userA.id, deviceId: original.deviceId, action: 'LOGIN_ATTEMPT', state: 'SUCCESS' },
                orderBy: { timestamp: 'desc' },
            });
            expect(auditLog.debugLevel).toBe(0); // SUCCESS
        });

        afterEach(() => {
            mockUserAgent.mockImplementation(() => getMockUserAgent());
        });
    });

    it('deleting a device also deletes its sessions and refresh tokens', async () => {
        await login(userA.identifier);
        const { deviceId } = getAccount(userA.id)!;
        expect(await prisma.session.count({ where: { deviceId } })).toBeGreaterThan(0);

        await prisma.device.delete({ where: { id: deviceId } });

        expect(await prisma.session.count({ where: { deviceId } })).toBe(0);
        expect(await prisma.refreshToken.count({ where: { deviceId } })).toBe(0);
    });

    it('logout invalidates the current session and only affects the current user', async () => {
        await login(userA.identifier);
        const sessionA = ironSession.sessionId!;
        await login(userB.identifier);
        const { sessionId: sessionB, deviceId: deviceB } = ironSession;

        ironSession = {
            user: { id: userB.id },
            sessionId: sessionB,
            deviceId: deviceB,
            save: vi.fn(),
            destroy: vi.fn(),
        };
        await userLogout();

        expect(ironSession.destroy).toHaveBeenCalled();
        expect((await prisma.session.findUniqueOrThrow({ where: { id: sessionB } })).valid).toBe(false);
        expect(await prisma.refreshToken.count({ where: { userId: userB.id, deviceId: deviceB, status: "active" } })).toBe(0);
        expect(await prisma.refreshToken.count({ where: { userId: userB.id, deviceId: deviceB, status: "revoked", revokedReason: "LOGOUT", revokedAt: { not: null } } })).toBe(1);

        expect((await prisma.session.findUniqueOrThrow({ where: { id: sessionA } })).valid).toBe(true);
        expect(await prisma.refreshToken.count({ where: { userId: userA.id, sessionId: sessionA, status: "active" } })).toBe(1);
        // the device stays known for the next login
        expect(getAccount(userB.id)?.deviceId).toBe(deviceB);
    });
});
