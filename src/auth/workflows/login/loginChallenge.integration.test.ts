/**
 * Integration Tests: pre-auth login challenge for MFA — ticket #755
 *
 * Runs the real password step (Login), MFA step (LoginMfa) and resend (ResendLoginEmailCode) against the database.
 *
 * Mocked:
 *  - next/headers (cookies, headers) — cookies are backed by in-memory jars ("browsers"); AsyncLocalStorage
 *    selects the jar, so parallel requests can come from different browsers
 *  - next/server (userAgent)
 *  - @/auth/shared/ironSession             — plain object with save/destroy spies
 *  - @/lib/email/emailToken        — captures the plaintext email code
 *  - @/lib/email/passwordCompromisedEmail
 */

import { prisma } from '@/lib/db';
import { sendTokenViaEmail } from '@/lib/email/emailToken';
import { sendPasswordCompromisedEmail } from '@/lib/email/passwordCompromisedEmail';
import { getIronSession } from '../../shared/ironSession';
import { AsyncLocalStorage } from 'async_hooks';
import { Secret, TOTP } from 'otpauth';
import { staticData } from '../../../../vitest/setup-dal-integration';
import { getHeaderGetMockImplementation, getMockUserAgent } from '../../__testHelpers__/mockData';
import { AuthConfig } from '../../shared/config';
import { sha256Hash } from '../../shared/crypto';
import { LogDebugLevel } from '../../shared/LogDebugLevel.enum';
import { userLogin } from './passwordStep';
import * as Limits from '../../shared/limits';
import { userLoginMfa } from './mfaStep';
import { resendLoginEmailCode } from './resendEmailCode';

// ===== NEXT.JS MOCKS =====
type CookieJar = Map<string, string>;
const defaultJar: CookieJar = new Map();
const browser = new AsyncLocalStorage<CookieJar>();
const currentJar = () => browser.getStore() ?? defaultJar;
/** runs a request in another browser (own cookie jar) */
const inBrowser = <T,>(jar: CookieJar, fn: () => Promise<T>) => browser.run(jar, fn);
const mockHeadersGet = vi.fn();

vi.mock('next/headers', () => ({
    cookies: vi.fn(async () => {
        const jar = currentJar();
        return {
            get: (name: string) => jar.has(name) ? { name, value: jar.get(name) } : undefined,
            set: (name: string, value: string) => { jar.set(name, value); },
            delete: (opts: string | { name: string }) => { jar.delete(typeof opts === 'string' ? opts : opts.name); },
            getAll: vi.fn(() => []),
            has: (name: string) => jar.has(name),
        };
    }),
    headers: vi.fn(async () => ({
        get: mockHeadersGet,
    })),
}));

vi.mock('next/server', () => ({
    userAgent: vi.fn(() => getMockUserAgent()),
}));

// all email modules resolve to vitest/helpers/emailStubs.ts (see vitest.dal-integration.config.ts): one mock for all
vi.mock('@/lib/email/emailToken', async (importOriginal) => ({
    ...await importOriginal<object>(),
    sendTokenViaEmail: vi.fn(async () => { }),
    sendPasswordCompromisedEmail: vi.fn(async () => { }),
}));

// ===== IRON SESSION MOCK =====
const mockGetIronSession = vi.mocked(getIronSession);
const mockSendToken = vi.mocked(sendTokenViaEmail);
const mockSendCompromised = vi.mocked(sendPasswordCompromisedEmail);
type MockIronSession = { user?: { id: string }, sessionId?: string, deviceId?: string, save: () => Promise<void>, destroy: () => void };
let ironSession: MockIronSession;

const password = process.env.TEST_USER_PASSWORD ?? "Test!234";
const totpSecret = new Secret({ size: 20 });
let ipCounter = 0;

describe('Pre-auth login challenge (#755)', () => {
    const organisationId = staticData.organisationId;
    /** email MFA user without seeded devices */
    const emailUser = { id: staticData.ids.userIds[3], identifier: 'test1@test.com' };
    /** TOTP MFA user */
    const totpUser = { id: staticData.ids.userIds[2], identifier: 'test2@test.com' };
    let totpAppId: string;

    const login = (identifier: string) => userLogin({ organisationId, identifier, password });
    const lastEmailCode = () => mockSendToken.mock.lastCall![1] as string;
    const challengeCookie = () => currentJar().get(AuthConfig.challengeCookie);
    const challengeIdFromCookie = (value = challengeCookie()) => value!.split('.')[0];
    const getChallenge = (id = challengeIdFromCookie()) => prisma.loginChallenge.findUniqueOrThrow({ where: { id }, omit: { secretHash: false, codeHash: false } });
    const totp = () => new TOTP({ secret: totpSecret, digits: 6, period: 30 });
    const auditEntries = (userId: string) => prisma.auditLog.findMany({ where: { userId }, orderBy: { timestamp: 'asc' } });

    beforeAll(async () => {
        await staticData.resetData();
        const app = await prisma.twoFactorApp.create({
            data: { userId: totpUser.id, appName: 'Authenticator', secret: totpSecret.base32, verifiedAt: new Date() },
        });
        totpAppId = app.id;
    });

    afterAll(async () => {
        await staticData.cleanup.removeOrganisation();
    });

    beforeEach(async () => {
        vi.clearAllMocks();
        defaultJar.clear();

        // new IP per test: isolates the module-level IP rate limiter
        ipCounter++;
        mockHeadersGet.mockImplementation(getHeaderGetMockImplementation({ ipAddress: `10.75.5.${ipCounter}` }));

        ironSession = {
            save: vi.fn().mockResolvedValue(undefined),
            destroy: vi.fn(),
        };
        mockGetIronSession.mockImplementation(async () => ironSession as unknown as Awaited<ReturnType<typeof getIronSession>>);

        await prisma.user.update({ where: { id: emailUser.id }, data: { twoFAEnabled: true, default2FAMethod: null, failedLoginCount: 0, active: true } });
        await prisma.user.update({ where: { id: totpUser.id }, data: { twoFAEnabled: true, default2FAMethod: totpAppId, failedLoginCount: 0, active: true } });
        await prisma.twoFactorApp.update({ where: { id: totpAppId }, data: { lastUsedStep: null, lastUsedAt: null, verifiedAt: new Date() } });
        await prisma.loginChallenge.deleteMany({ where: { organisationId } });
        await Limits.resetUserLoginLimits(emailUser.id);
        await Limits.resetUserLoginLimits(totpUser.id);
    });

    describe('password step', () => {
        it('creates a challenge bound by an httpOnly cookie and creates neither device nor session', async () => {
            const devicesBefore = await prisma.device.count({ where: { userId: emailUser.id } });
            const sessionsBefore = await prisma.session.count({ where: { userId: emailUser.id } });

            const result = await login(emailUser.identifier);
            expect(result).toEqual({ loginSuccessful: false, exceptionType: "TwoFactorRequired", methods: [{ id: "email", type: "email" }] });
            // the challenge id is only in the cookie, never in the response
            expect(JSON.stringify(result)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);

            const cookie = challengeCookie()!;
            expect(cookie).toMatch(/^[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/);
            const [id, secret] = cookie.split('.');
            const challenge = await getChallenge(id);
            expect(challenge.secretHash).toBe(sha256Hash(secret));
            expect(challenge.attempts).toBe(0);
            expect(challenge.methods).toEqual(["email"]);
            expect(challenge.expiresAt.getTime() - Date.now()).toBeGreaterThan(9 * 60 * 1000);
            expect(challenge.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(10 * 60 * 1000);

            expect(await prisma.device.count({ where: { userId: emailUser.id } })).toBe(devicesBefore);
            expect(await prisma.session.count({ where: { userId: emailUser.id } })).toBe(sessionsBefore);
            expect(currentJar().has(AuthConfig.deviceCookie)).toBe(false);
            expect(currentJar().has(AuthConfig.refreshTokenCookie)).toBe(false);
        });

        it('sends a 6-digit email code and stores only its hash', async () => {
            await login(emailUser.identifier);

            expect(mockSendToken).toHaveBeenCalledTimes(1);
            const code = lastEmailCode();
            expect(code).toMatch(/^\d{6}$/);
            const challenge = await getChallenge();
            expect(challenge.codeHash).toBe(sha256Hash(code));
        });

        it('offers email and the verified TOTP apps, the default method first, and sends no email for TOTP', async () => {
            await prisma.twoFactorApp.create({ data: { userId: totpUser.id, appName: 'Unverified', secret: new Secret().base32 } });

            const result = await login(totpUser.identifier);
            expect(result).toEqual({
                loginSuccessful: false,
                exceptionType: "TwoFactorRequired",
                methods: [
                    { id: totpAppId, type: "totp", name: "Authenticator" },
                    { id: "email", type: "email" },
                ],
            });
            expect(mockSendToken).not.toHaveBeenCalled();
            expect((await getChallenge()).codeHash).toBeNull();

            await prisma.twoFactorApp.deleteMany({ where: { userId: totpUser.id, appName: 'Unverified' } });
        });

        it('writes an INFO audit entry for the created challenge without secrets', async () => {
            await login(emailUser.identifier);
            const [, secret] = challengeCookie()!.split('.');

            const entries = await auditEntries(emailUser.id);
            const created = entries.find(e => e.action === "LOGIN_MFA_CHALLENGE");
            expect(created).toMatchObject({ debugLevel: LogDebugLevel.INFO, state: "SUCCESS" });
            expect(created!.details).toContain("device: unknown");
            for (const entry of entries) {
                expect(entry.details).not.toContain(secret);
                expect(entry.details).not.toContain(lastEmailCode());
            }
        });

        it('keeps at most 3 open challenges per user and burns the oldest', async () => {
            const ids: string[] = [];
            for (let i = 0; i < 4; i++) {
                defaultJar.clear();
                await login(emailUser.identifier);
                ids.push(challengeIdFromCookie());
            }

            const first = await getChallenge(ids[0]);
            expect(first.burnedAt).not.toBeNull();
            expect(first.codeHash).toBeNull();
            expect(await prisma.loginChallenge.count({ where: { userId: emailUser.id, burnedAt: null, consumedAt: null } })).toBe(3);
        });

        it.each([
            ['email', () => emailUser],
            ['TOTP', () => totpUser],
        ] as const)('limits challenge creation per user identically for %s users', async (_, getUser) => {
            const user = getUser();
            for (let i = 0; i < 5; i++) {
                expect(await login(user.identifier)).toMatchObject({ exceptionType: "TwoFactorRequired" });
            }
            expect(await login(user.identifier)).toEqual({ loginSuccessful: false, exceptionType: "TooManyRequests" });
            expect(await login(user.identifier)).toEqual({ loginSuccessful: false, exceptionType: "TooManyRequests" });

            // logged and notified once per window
            const limitEntries = (await auditEntries(user.id)).filter(e => e.details?.includes("Challenge-creation limit"));
            expect(limitEntries).toHaveLength(1);
            expect(limitEntries[0].debugLevel).toBe(LogDebugLevel.WARNING);
            expect(mockSendCompromised).toHaveBeenCalledTimes(1);
            expect(mockSendCompromised).toHaveBeenCalledWith(user.id);
        });

        it('skips the email when the per-user email limit is reached, the response stays the same', async () => {
            // 1 email with the challenge + 3 resends + 1 email with the next challenge = 5 emails
            await login(emailUser.identifier);
            for (let i = 0; i < 3; i++) {
                expect(await resendLoginEmailCode()).toEqual({ success: true });
            }
            defaultJar.clear();
            await login(emailUser.identifier);
            expect(mockSendToken).toHaveBeenCalledTimes(5);

            defaultJar.clear();
            const result = await login(emailUser.identifier);
            expect(result).toEqual({ loginSuccessful: false, exceptionType: "TwoFactorRequired", methods: [{ id: "email", type: "email" }] });
            expect(mockSendToken).toHaveBeenCalledTimes(5);
            expect((await getChallenge()).codeHash).toBeNull();

            const entries = (await auditEntries(emailUser.id)).filter(e => e.details?.includes("Email-send limit"));
            expect(entries).toHaveLength(1);
            expect(entries[0].debugLevel).toBe(LogDebugLevel.WARNING);
        });
    });

    describe('MFA step with email', () => {
        it('completes the login in a browser that never logged in before and only then creates the device', async () => {
            const devicesBefore = await prisma.device.count({ where: { userId: emailUser.id } });
            await login(emailUser.identifier);
            const challengeId = challengeIdFromCookie();

            const result = await userLoginMfa({ method: "email", code: lastEmailCode() });
            expect(result).toEqual({ loginSuccessful: true });

            expect(await prisma.device.count({ where: { userId: emailUser.id } })).toBe(devicesBefore + 1);
            expect(currentJar().has(AuthConfig.deviceCookie)).toBe(true);
            expect(currentJar().has(AuthConfig.refreshTokenCookie)).toBe(true);
            expect(challengeCookie()).toBeUndefined();

            const challenge = await getChallenge(challengeId);
            expect(challenge.consumedAt).not.toBeNull();
            expect(challenge.codeHash).toBeNull();

            const session = await prisma.session.findUniqueOrThrow({ where: { id: ironSession.sessionId } });
            expect(session.userId).toBe(emailUser.id);
            const success = (await auditEntries(emailUser.id)).find(e => e.debugLevel === LogDebugLevel.SUCCESS && e.action === "LOGIN_ATTEMPT");
            expect(success?.details).toContain("mfa: email");
        });

        it('counts a wrong code on the challenge and towards the lockout', async () => {
            await login(emailUser.identifier);

            const result = await userLoginMfa({ method: "email", code: lastEmailCode() === "000000" ? "111111" : "000000" });
            expect(result).toEqual({ loginSuccessful: false, exceptionType: "AuthenticationFailed" });

            expect((await getChallenge()).attempts).toBe(1);
            const user = await prisma.user.findUniqueOrThrow({ where: { id: emailUser.id } });
            expect(user.failedLoginCount).toBe(1);
            // the challenge cookie stays: the user may retry
            expect(challengeCookie()).toBeDefined();
        });

        it('burns the challenge after 5 wrong codes and sends the "password compromised?" email', async () => {
            await login(emailUser.identifier);
            const code = lastEmailCode();
            const wrongCode = code === "000000" ? "111111" : "000000";
            const challengeId = challengeIdFromCookie();
            const cookie = challengeCookie()!;

            for (let i = 0; i < 4; i++) {
                expect(await userLoginMfa({ method: "email", code: wrongCode })).toEqual({ loginSuccessful: false, exceptionType: "AuthenticationFailed" });
            }
            expect(await userLoginMfa({ method: "email", code: wrongCode })).toEqual({ loginSuccessful: false, exceptionType: "AuthenticationFailed", restartLogin: true });

            const challenge = await getChallenge(challengeId);
            expect(challenge.burnedAt).not.toBeNull();
            expect(challenge.attempts).toBe(5);
            expect(challengeCookie()).toBeUndefined();
            expect(mockSendCompromised).toHaveBeenCalledWith(emailUser.id);
            const burned = (await auditEntries(emailUser.id)).find(e => e.details?.includes("burned after"));
            expect(burned?.debugLevel).toBe(LogDebugLevel.WARNING);

            // even the correct code does not work anymore
            currentJar().set(AuthConfig.challengeCookie, cookie);
            expect(await userLoginMfa({ method: "email", code })).toMatchObject({ loginSuccessful: false, restartLogin: true });
        });

        it('allows at most 5 attempts even when the codes are sent in parallel', async () => {
            await login(emailUser.identifier);
            const code = lastEmailCode();
            const wrongCode = code === "000000" ? "111111" : "000000";
            const challengeId = challengeIdFromCookie();

            await Promise.all(Array.from({ length: 10 }, () => userLoginMfa({ method: "email", code: wrongCode })));

            const challenge = await getChallenge(challengeId);
            expect(challenge.attempts).toBeLessThanOrEqual(5);
            expect(challenge.burnedAt).not.toBeNull();
        });

        it('rejects an expired challenge', async () => {
            await login(emailUser.identifier);
            await prisma.loginChallenge.update({ where: { id: challengeIdFromCookie() }, data: { expiresAt: new Date(Date.now() - 1000) } });

            const result = await userLoginMfa({ method: "email", code: lastEmailCode() });
            expect(result).toEqual({ loginSuccessful: false, exceptionType: "AuthenticationFailed", restartLogin: true });
            expect(challengeCookie()).toBeUndefined();
            const expired = (await auditEntries(emailUser.id)).find(e => e.details === "Login challenge expired");
            expect(expired?.debugLevel).toBe(LogDebugLevel.INFO);
        });

        it('cannot be completed from another browser (missing or wrong challenge secret)', async () => {
            const startedAt = new Date();
            await login(emailUser.identifier);
            const code = lastEmailCode();
            const challengeId = challengeIdFromCookie();

            // no cookie at all
            expect(await inBrowser(new Map(), () => userLoginMfa({ method: "email", code })))
                .toEqual({ loginSuccessful: false, exceptionType: "AuthenticationFailed", restartLogin: true });

            // right challenge id, wrong secret
            const foreignBrowser: CookieJar = new Map([[AuthConfig.challengeCookie, `${challengeId}.${'A'.repeat(43)}`]]);
            expect(await inBrowser(foreignBrowser, () => userLoginMfa({ method: "email", code })))
                .toEqual({ loginSuccessful: false, exceptionType: "AuthenticationFailed", restartLogin: true });

            const challenge = await getChallenge(challengeId);
            expect(challenge.consumedAt).toBeNull();
            expect(challenge.attempts).toBe(0);
            const tampering = (await auditEntries(emailUser.id)).filter(e => e.details === "Unknown login challenge or wrong challenge secret");
            // the wrong-secret request cannot be assigned to the user
            expect(tampering).toHaveLength(0);
            expect(await prisma.auditLog.count({ where: { details: "Unknown login challenge or wrong challenge secret", debugLevel: LogDebugLevel.WARNING, ipAddress: `10.75.5.${ipCounter}`, timestamp: { gte: startedAt } } })).toBe(1);

            // the real browser still completes the login
            expect(await userLoginMfa({ method: "email", code })).toEqual({ loginSuccessful: true });
        });

        it('cannot reuse a consumed challenge', async () => {
            await login(emailUser.identifier);
            const code = lastEmailCode();
            const cookie = challengeCookie()!;
            expect(await userLoginMfa({ method: "email", code })).toEqual({ loginSuccessful: true });

            currentJar().set(AuthConfig.challengeCookie, cookie);
            expect(await userLoginMfa({ method: "email", code })).toEqual({ loginSuccessful: false, exceptionType: "AuthenticationFailed", restartLogin: true });
            const replay = (await auditEntries(emailUser.id)).find(e => e.details?.includes("already consumed or burned"));
            expect(replay?.debugLevel).toBe(LogDebugLevel.WARNING);
        });

        it('completes the login only once for parallel submits of the correct code', async () => {
            await login(emailUser.identifier);
            const code = lastEmailCode();
            const cookie = challengeCookie()!;
            const sessionsBefore = await prisma.session.count({ where: { userId: emailUser.id } });

            const results = await Promise.all([1, 2, 3].map(() =>
                inBrowser(new Map([[AuthConfig.challengeCookie, cookie]]), () => userLoginMfa({ method: "email", code }))
            ));

            expect(results.filter(r => r.loginSuccessful)).toHaveLength(1);
            expect(await prisma.session.count({ where: { userId: emailUser.id } })).toBe(sessionsBefore + 1);
        });

        it('rejects a user that was deactivated during the challenge and burns the challenge', async () => {
            await login(emailUser.identifier);
            const challengeId = challengeIdFromCookie();
            await prisma.user.update({ where: { id: emailUser.id }, data: { active: false } });

            expect(await userLoginMfa({ method: "email", code: lastEmailCode() }))
                .toEqual({ loginSuccessful: false, exceptionType: "AuthenticationFailed", restartLogin: true });
            expect((await getChallenge(challengeId)).burnedAt).not.toBeNull();
        });

        it('locks the user when wrong MFA codes reach the lockout threshold', async () => {
            await login(emailUser.identifier);
            await prisma.user.update({ where: { id: emailUser.id }, data: { failedLoginCount: 9 } });
            const code = lastEmailCode();

            const result = await userLoginMfa({ method: "email", code: code === "000000" ? "111111" : "000000" });
            expect(result).toEqual({ loginSuccessful: false, exceptionType: "User Blocked", restartLogin: true });

            const user = await prisma.user.findUniqueOrThrow({ where: { id: emailUser.id } });
            expect(user.active).toBe(false);
        });

        it('rejects a method that is not part of the challenge', async () => {
            await login(emailUser.identifier);
            const result = await userLoginMfa({ method: totpAppId, code: totp().generate() });
            expect(result).toEqual({ loginSuccessful: false, exceptionType: "AuthenticationFailed" });
            expect((await getChallenge()).attempts).toBe(1);
        });
    });

    describe('resend email code', () => {
        it('replaces the code without resetting the attempts', async () => {
            await login(emailUser.identifier);
            const firstCode = lastEmailCode();
            await userLoginMfa({ method: "email", code: firstCode === "000000" ? "111111" : "000000" });

            expect(await resendLoginEmailCode()).toEqual({ success: true });
            const secondCode = lastEmailCode();
            const challenge = await getChallenge();
            expect(challenge.codeHash).toBe(sha256Hash(secondCode));
            expect(challenge.attempts).toBe(1);
            expect(challenge.resendCount).toBe(1);

            expect(await userLoginMfa({ method: "email", code: secondCode })).toEqual({ loginSuccessful: true });
        });

        it('is limited per challenge', async () => {
            await login(emailUser.identifier);
            for (let i = 0; i < AuthConfig.loginChallenge.maxResends; i++) {
                expect(await resendLoginEmailCode()).toEqual({ success: true });
            }
            expect(await resendLoginEmailCode()).toEqual({ success: false, exceptionType: "TooManyRequests" });
            const limit = (await auditEntries(emailUser.id)).find(e => e.details === "Resend limit of the login challenge reached");
            expect(limit?.debugLevel).toBe(LogDebugLevel.WARNING);
        });

        it('lets a TOTP user switch to email on the same challenge', async () => {
            await login(totpUser.identifier);
            const challengeId = challengeIdFromCookie();

            expect(await resendLoginEmailCode()).toEqual({ success: true });
            expect(await userLoginMfa({ method: "email", code: lastEmailCode() })).toEqual({ loginSuccessful: true });
            expect((await getChallenge(challengeId)).consumedAt).not.toBeNull();
        });

        it('requires a valid challenge cookie', async () => {
            expect(await resendLoginEmailCode()).toEqual({ success: false, exceptionType: "AuthenticationFailed", restartLogin: true });
            expect(mockSendToken).not.toHaveBeenCalled();
        });
    });

    describe('MFA step with TOTP', () => {
        it('completes the login and stores the used time step', async () => {
            await login(totpUser.identifier);
            const result = await userLoginMfa({ method: totpAppId, code: totp().generate() });
            expect(result).toEqual({ loginSuccessful: true });

            const app = await prisma.twoFactorApp.findUniqueOrThrow({ where: { id: totpAppId } });
            expect(app.lastUsedStep).toBe(totp().counter());
            expect(app.lastUsedAt).not.toBeNull();
        });

        it('does not accept the same code twice', async () => {
            const code = totp().generate();
            await login(totpUser.identifier);
            expect(await userLoginMfa({ method: totpAppId, code })).toEqual({ loginSuccessful: true });

            defaultJar.clear();
            await login(totpUser.identifier);
            expect(await userLoginMfa({ method: totpAppId, code })).toEqual({ loginSuccessful: false, exceptionType: "AuthenticationFailed" });
            const replay = (await auditEntries(totpUser.id)).find(e => e.details?.includes("time step was already used"));
            expect(replay?.debugLevel).toBe(LogDebugLevel.WARNING);
        });

        it('does not accept the same code twice in parallel from two browsers', async () => {
            const browserA: CookieJar = new Map();
            const browserB: CookieJar = new Map();
            await inBrowser(browserA, () => login(totpUser.identifier));
            await inBrowser(browserB, () => login(totpUser.identifier));
            const code = totp().generate();

            const results = await Promise.all([
                inBrowser(browserA, () => userLoginMfa({ method: totpAppId, code })),
                inBrowser(browserB, () => userLoginMfa({ method: totpAppId, code })),
            ]);
            expect(results.filter(r => r.loginSuccessful)).toHaveLength(1);
        });

        it('rejects an app that is not verified', async () => {
            await login(totpUser.identifier);
            await prisma.twoFactorApp.update({ where: { id: totpAppId }, data: { verifiedAt: null } });

            expect(await userLoginMfa({ method: totpAppId, code: totp().generate() })).toEqual({ loginSuccessful: false, exceptionType: "AuthenticationFailed" });
            const rejected = (await auditEntries(totpUser.id)).find(e => e.details === "TOTP app rejected (appNotVerified)");
            expect(rejected?.debugLevel).toBe(LogDebugLevel.WARNING);
        });
    });
});
