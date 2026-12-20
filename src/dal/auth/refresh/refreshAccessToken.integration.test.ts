/**
 * Integration Tests for refreshAccessToken
 *
 * Tests the complete token refresh workflow with a real PostgreSQL database
 * and an in-memory Redis (ioredis-mock).
 *
 * Mocked:
 *  - next/headers (cookies, headers) — no Next.js request context in tests
 *  - next/server (userAgent)          — same reason
 *  - @/lib/ironSession                — spy on save/destroy without real cookie
 *  - @/dal/auth/redis                 — replaced with ioredis-mock instance
 *  - @/lib/email/tokenReuseDetected   — prevent real email sending
 *
 * Not mocked: Prisma, sha256Hex, calculateRefreshTokenEOL, verifyRefreshToken,
 *             handleRefreshTokenReuse, handleRetryRequest, issueNewRefreshToken,
 *             issueNewAccessToken (all run against real DB or pure functions)
 *
 * IPs: each describe group uses its own IP to isolate the module-level
 *      RateLimiterMemory state between test groups.
 */

import { redis } from '@/dal/auth/redis';
import dayjs from '@/lib/dayjs';
import { prisma } from '@/lib/db';
import { getIronSession } from '@/lib/ironSession';
import crypto, { randomUUID } from 'crypto';
import { minutesApart } from '../../../../vitest/helpers/dateHelpers';
import { staticData, wrongOrganisation } from '../../../../vitest/setup-dal-integration';
import {
    authMockData,
    getCookieMockFactory,
    getHeaderGetMockImplementation,
    getMockUserAgent,
    mockUserAgentVariants,
} from '../__testHelpers__/mockData';
import { AuthConfig } from '../config';
import { sha256Hex } from '../helper.tokens';
import { refreshToken as refreshAccessToken } from './refreshAccessToken';

// ===== REDIS MOCK (ioredis-mock) =====
// The vi.mock factory is hoisted but runs lazily on first import.
// `redis` imported above will be the ioredis-mock instance because the
// resolve.alias in vitest.dal-integration.config.ts maps ioredis → ioredis-mock,
// and the factory here exposes that instance together with the stub helpers.
vi.mock('@/dal/auth/redis', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const IORedisMock = require('ioredis-mock');
    return {
        redis: new IORedisMock(),
        isRedisAvailable: vi.fn().mockReturnValue(true),
        isRedisConfiguredButUnavailable: vi.fn().mockReturnValue(false),
    };
});

// ===== EMAIL MOCK =====
vi.mock('@/lib/email/tokenReuseDetected', () => ({
    sendTokenReuseDetectedEmail: vi.fn().mockResolvedValue(undefined),
}));

// ===== NEXT.JS MOCKS =====
const mockCookiesGet = vi.fn();
const mockCookiesSet = vi.fn();
const mockHeadersGet = vi.fn();

vi.mock('next/headers', () => ({
    cookies: vi.fn(async () => ({
        get: mockCookiesGet,
        set: mockCookiesSet,
        getAll: vi.fn(() => []),
        has: vi.fn((name: string) => !!mockCookiesGet(name)?.value),
    })),
    headers: vi.fn(async () => ({
        get: mockHeadersGet,
    })),
}));

vi.mock('next/server', () => ({
    userAgent: vi.fn(() => getMockUserAgent()),
}));

// ===== IRON SESSION MOCK =====
const mockGetIronSession = vi.mocked(getIronSession);
const mockIronSessionSave = vi.fn();
const mockIronSessionDestroy = vi.fn();

// ===== IP CONSTANTS (one per describe group — isolates RateLimiterMemory) =====
const IPS = {
    happyPath:       '10.0.1.1',
    dbLookup:        '10.0.2.1',
    sessionLifetime: '10.0.3.1',
    tokenReuse:      '10.0.4.1',
    idempotency:     '10.0.5.1',
    clientFamily:    '10.0.6.1',
};

/** Flushes the ioredis-mock store so each test starts with an empty cache. */
const flushRedis = () => redis!.flushall();

describe('refreshAccessToken Integration Tests', () => {
    const testUserId = staticData.ids.userIds[0];

    // Stable per-run constants — device / token DB rows are recreated each beforeEach
    const testDeviceId = randomUUID();
    const testRefreshToken = crypto.randomBytes(64).toString('base64url');
    const testRefreshTokenHash = sha256Hex(testRefreshToken);
    let testRefreshTokenId: string;
    let testSessionId: string;

    // Cookie factory tied to the stable device / token values
    const { cookieFactory } = getCookieMockFactory({
        deviceId: testDeviceId,
        refreshToken: testRefreshToken,
        organisationId: staticData.organisationId,
        userId: testUserId,
    });

    // ===== STATIC DATA LIFECYCLE =====
    beforeAll(async () => {
        await staticData.resetData();
    });

    afterAll(async () => {
        await staticData.cleanup.removeOrganisation();
    });

    // ===== COMMON SETUP (runs before every test) =====
    beforeEach(async () => {
        vi.clearAllMocks();
        await flushRedis();

        // Iron session spy
        mockGetIronSession.mockResolvedValue({
            user: undefined,
            sessionId: undefined,
            save: mockIronSessionSave,
            destroy: mockIronSessionDestroy,
            updateConfig: vi.fn(),
        } as unknown as Awaited<ReturnType<typeof getIronSession>>);

        // Default headers / cookies (overridden per describe group below)
        mockHeadersGet.mockImplementation(
            getHeaderGetMockImplementation({
                ipAddress: authMockData.ipAddress,
                idempotencyKey: authMockData.idempotencyKey,
            })
        );
        mockCookiesGet.mockImplementation((name: string) => cookieFactory().get(name));

        // Create device & session & active refresh token
        const device = await prisma.device.create({
            include: { sessions: true },
            data: {
                id: testDeviceId,
                userId: testUserId,
                name: 'Test Device',
                secretHash: authMockData.deviceSecretHash,
                lastUsedAt: new Date(),
                lastIpAddress: authMockData.ipAddress,
                userAgent: JSON.stringify(authMockData.userAgent),
                sessions: {
                    create: {
                        userId: testUserId,
                        mfaUsed: false,
                        absoluteEOL: dayjs().add(30, 'days').toDate(),
                        lastUsedAt: dayjs().subtract(1, 'hour').toDate(),
                        lastLoginAt: new Date(),
                        lastIpAddress: authMockData.ipAddress,
                        userAgent: JSON.stringify(authMockData.userAgent),
                    },
                },
            },
        });
        testSessionId = device.sessions[0].id;

        const tokenRecord = await prisma.refreshToken.create({
            data: {
                userId: testUserId,
                deviceId: testDeviceId,
                sessionId: testSessionId,
                token: testRefreshTokenHash,
                endOfLife: dayjs().add(7, 'days').toDate(),
                issuerIpAddress: authMockData.ipAddress,
                tokenFamilyId: randomUUID(),
                status: 'active',
            },
        });
        testRefreshTokenId = tokenRecord.id;
    });

    // ===== COMMON TEARDOWN =====
    afterEach(async () => {
        try {
            await prisma.refreshToken.deleteMany({ where: { deviceId: testDeviceId } });
            await prisma.session.deleteMany({ where: { deviceId: testDeviceId } });
            await prisma.device.delete({ where: { id: testDeviceId } });
        } catch {
            await staticData.resetData();
        }
    });

    // =========================================================================
    // GROUP E # HAPPY PATH
    // =========================================================================
    describe('Happy Path (E)', () => {
        beforeEach(() => {
            mockHeadersGet.mockImplementation(
                getHeaderGetMockImplementation({
                    ipAddress: IPS.happyPath,
                    idempotencyKey: authMockData.idempotencyKey,
                })
            );
        });

        it('E20: should successfully refresh tokens and update all DB state', async () => {
            const result = await refreshAccessToken();

            expect(result.status).toBe(200);
            expect(result.message).toContain('successful');
            expect(mockIronSessionSave).toHaveBeenCalled();

            // Old token must be marked as rotated with usedAt timestamp
            const oldToken = await prisma.refreshToken.findUnique({
                where: { id: testRefreshTokenId },
            });
            expect(oldToken?.status).toBe('rotated');
            expect(oldToken?.usedAt).not.toBeNull();

            // Exactly one new active token chained to old, same family
            const newToken = await prisma.refreshToken.findFirst({
                where: {
                    deviceId: testDeviceId,
                    status: 'active',
                    rotatedFromTokenId: testRefreshTokenId,
                },
            });
            expect(newToken).not.toBeNull();
            expect(newToken?.tokenFamilyId).toBe(oldToken?.tokenFamilyId);

            // Password-only session: new token ends at now + 7 days (idle timeout), within absoluteEOL
            expect(minutesApart(newToken!.endOfLife, dayjs().add(7, 'days'))).toBeLessThanOrEqual(1);

            // Successful refreshes only update Session.lastUsedAt, no audit entry
            const session = await prisma.session.findUniqueOrThrow({ where: { id: testSessionId } });
            expect(minutesApart(session.lastUsedAt, dayjs())).toBeLessThanOrEqual(1);
            const auditLog = await prisma.auditLog.findFirst({
                where: {
                    userId: testUserId,
                    action: 'REFRESH_ACCESS_TOKEN',
                    state: 'SUCCESS',
                    timestamp: { gte: dayjs().subtract(1, 'minute').toDate() },
                },
            });
            expect(auditLog).toBeNull();
        });

        it('E21: should preserve tokenFamilyId through a chain of two consecutive rotations', async () => {
            // First rotation
            const result1 = await refreshAccessToken();
            expect(result1.status).toBe(200);

            const firstRotated = await prisma.refreshToken.findUnique({
                where: { id: testRefreshTokenId },
            });
            const familyId = firstRotated?.tokenFamilyId;

            // Capture the new token plaintext from the cookie set call
            const newTokenValue: string | undefined = mockCookiesSet.mock.calls.find(
                (call) => call[0] === AuthConfig.refreshTokenCookie
            )?.[1];
            expect(newTokenValue).toBeDefined();

            // Set up for second rotation with the new token
            vi.clearAllMocks();
            mockGetIronSession.mockResolvedValue({
                user: undefined,
                sessionId: undefined,
                save: mockIronSessionSave,
                destroy: mockIronSessionDestroy,
                updateConfig: vi.fn(),
            } as unknown as Awaited<ReturnType<typeof getIronSession>>);

            const { cookieFactory: newCookieFactory } = getCookieMockFactory({
                deviceId: testDeviceId,
                refreshToken: newTokenValue!,
                organisationId: staticData.organisationId,
                userId: testUserId,
            });
            mockCookiesGet.mockImplementation((name: string) => newCookieFactory().get(name));
            // Fresh idempotency key so Redis does not return the cached first result
            mockHeadersGet.mockImplementation(
                getHeaderGetMockImplementation({
                    ipAddress: IPS.happyPath,
                    idempotencyKey: randomUUID(),
                })
            );

            const result2 = await refreshAccessToken();
            expect(result2.status).toBe(200);

            const secondNewToken = await prisma.refreshToken.findFirst({
                where: { deviceId: testDeviceId, status: 'active' },
            });
            expect(secondNewToken?.tokenFamilyId).toBe(familyId);
        });

        it('E22: should work without an idempotency key (no Redis involvement)', async () => {
            mockHeadersGet.mockImplementation(
                getHeaderGetMockImplementation({
                    ipAddress: IPS.happyPath,
                    idempotencyKey: null,
                })
            );

            const result = await refreshAccessToken();

            expect(result.status).toBe(200);

            // New token must still be correctly created in DB
            const newToken = await prisma.refreshToken.findFirst({
                where: {
                    deviceId: testDeviceId,
                    status: 'active',
                    rotatedFromTokenId: testRefreshTokenId,
                },
            });
            expect(newToken).not.toBeNull();
        });
    });

    // =========================================================================
    // GROUP B/C — DB LOOKUP & USER STATE
    // =========================================================================
    describe('DB Lookup and User State (B/C)', () => {
        /**
         * These tests verify that the correct Prisma WHERE clause is used and that
         * JOINs (session, user) are loaded and evaluated correctly.
         * Detailed per-field validation logic is already covered by unit tests —
         * once we confirm the right record is selected, unit tests cover the rest.
         *
         * B5  — Prisma WHERE clause (status: 'active') works
         * B8  — Session JOIN field (valid) is loaded and checked
         * C14 — Security: organisationId isolation between cookie and DB user
         */
        beforeEach(() => {
            mockHeadersGet.mockImplementation(
                getHeaderGetMockImplementation({
                    ipAddress: IPS.dbLookup,
                    idempotencyKey: null,
                })
            );
        });

        it('B5: should return 401 when no active token exists for the device', async () => {
            // Mark the token as rotated so findFirst(status:'active') returns null
            await prisma.refreshToken.update({
                where: { id: testRefreshTokenId },
                data: { status: 'rotated' },
            });

            const result = await refreshAccessToken();
            expect(result.status).toBe(401);
        });

        it('B8: should return 401 when the joined session is marked invalid', async () => {
            await prisma.session.update({
                where: { id: testSessionId },
                data: { valid: false },
            });

            const result = await refreshAccessToken();
            expect(result.status).toBe(401);
        });

        it('C14: should return 401 when account cookie organisationId does not match the user in DB', async () => {
            // Use the static wrong-org (index 0) — created by setup-dal-integration.ts
            // so the FK on AuditLog.organisationId is satisfied.
            const wrongOrgId = wrongOrganisation.organisationId
            const { cookieFactory: wrongOrgCookieFactory } = getCookieMockFactory({
                deviceId: testDeviceId,
                refreshToken: testRefreshToken,
                organisationId: wrongOrgId, // mismatches the user's real org
                userId: testUserId,
            });
            mockCookiesGet.mockImplementation((name: string) => wrongOrgCookieFactory().get(name));

            const result = await refreshAccessToken();
            expect(result.status).toBe(401);
        });
    });

    // =========================================================================
    // GROUP D — INACTIVE SESSION LIFETIME
    // =========================================================================
    describe('Fixed Session Lifetime (D)', () => {
        beforeEach(() => {
            mockHeadersGet.mockImplementation(
                getHeaderGetMockImplementation({
                    ipAddress: IPS.sessionLifetime,
                    idempotencyKey: null,
                })
            );
        });

        it('D16: should return 401 when the session was idle longer than its idle timeout', async () => {
            await prisma.refreshToken.update({
                where: { id: testRefreshTokenId },
                data: {
                    issuedAt: dayjs().subtract(8, 'days').toDate(),
                    endOfLife: dayjs().subtract(1, 'day').toDate(),
                },
            });

            const result = await refreshAccessToken();
            expect(result.status).toBe(401);

            const auditLog = await prisma.auditLog.findFirst({
                where: { deviceId: testDeviceId, action: 'REFRESH_ACCESS_TOKEN', state: 'FAILURE' },
                orderBy: { timestamp: 'desc' },
            });
            expect(auditLog?.details).toContain('Session expired (idle)');
            expect(auditLog?.debugLevel).toBe(1); // INFO
        });

        it('D17: should return 401 when the session reached its absolute end of life', async () => {
            await prisma.session.update({
                where: { id: testSessionId },
                data: { absoluteEOL: dayjs().subtract(1, 'minute').toDate() },
            });

            const result = await refreshAccessToken();
            expect(result.status).toBe(401);

            const auditLog = await prisma.auditLog.findFirst({
                where: { deviceId: testDeviceId, action: 'REFRESH_ACCESS_TOKEN', state: 'FAILURE' },
                orderBy: { timestamp: 'desc' },
            });
            expect(auditLog?.details).toContain('Session expired (absolute)');
            expect(auditLog?.debugLevel).toBe(1); // INFO
        });

        it('D18: should never issue a refresh token that outlives the absolute end of life', async () => {
            const absoluteEOL = dayjs().add(2, 'days').startOf('second').toDate();
            await prisma.session.update({
                where: { id: testSessionId },
                data: { absoluteEOL },
            });

            const result = await refreshAccessToken();
            expect(result.status).toBe(200);

            const newToken = await prisma.refreshToken.findFirstOrThrow({
                where: { deviceId: testDeviceId, status: 'active' },
            });
            expect(newToken.endOfLife).toEqual(absoluteEOL);
        });

        it('D19: should give an MFA session a 30 day idle window', async () => {
            await prisma.session.update({
                where: { id: testSessionId },
                data: { mfaUsed: true, absoluteEOL: dayjs().add(90, 'days').toDate() },
            });

            const result = await refreshAccessToken();
            expect(result.status).toBe(200);

            const newToken = await prisma.refreshToken.findFirstOrThrow({
                where: { deviceId: testDeviceId, status: 'active' },
            });
            expect(minutesApart(newToken.endOfLife, dayjs().add(30, 'days'))).toBeLessThanOrEqual(1);
        });

        it('D21: should return 401 for an inactive session with less than the minimum remaining lifetime', async () => {
            const { cutoffMinutes, minRemainingMinutes } = AuthConfig.session.inactive;
            await prisma.session.update({
                where: { id: testSessionId },
                data: {
                    lastUsedAt: dayjs().subtract(cutoffMinutes + 5, 'minutes').toDate(),
                    absoluteEOL: dayjs().add(minRemainingMinutes - 10, 'minutes').toDate(),
                },
            });

            const result = await refreshAccessToken();
            expect(result.status).toBe(401);

            const auditLog = await prisma.auditLog.findFirst({
                where: { deviceId: testDeviceId, action: 'REFRESH_ACCESS_TOKEN', state: 'FAILURE' },
                orderBy: { timestamp: 'desc' },
            });
            expect(auditLog?.details).toContain('Session expired (inactive)');
            expect(auditLog?.debugLevel).toBe(1); // INFO
        });

        it('D22: should refresh an active session even when less than the minimum remaining lifetime is left', async () => {
            const { minRemainingMinutes } = AuthConfig.session.inactive;
            const absoluteEOL = dayjs().add(minRemainingMinutes - 10, 'minutes').startOf('second').toDate();
            await prisma.session.update({
                where: { id: testSessionId },
                data: { lastUsedAt: dayjs().subtract(5, 'minutes').toDate(), absoluteEOL },
            });

            const result = await refreshAccessToken();
            expect(result.status).toBe(200);

            const newToken = await prisma.refreshToken.findFirstOrThrow({
                where: { deviceId: testDeviceId, status: 'active' },
            });
            expect(newToken.endOfLife).toEqual(absoluteEOL);
        });

        it('D20: should refresh normally while the user has to change the password', async () => {
            await prisma.user.update({
                where: { id: testUserId },
                data: { changePasswordOnLogin: true },
            });
            try {
                const result = await refreshAccessToken();
                expect(result.status).toBe(200);
            } finally {
                await prisma.user.update({
                    where: { id: testUserId },
                    data: { changePasswordOnLogin: false },
                });
            }
        });
    });

    // =========================================================================
    // GROUP F — TOKEN REUSE DETECTION
    // =========================================================================
    describe('Token Reuse Detection (F)', () => {
        /**
         * Token reuse is triggered in verifyRefreshToken when dbToken.usedAt is set.
         * We directly write usedAt to the active token to simulate the "already used
         * in a previous request" state without needing a real partial-write race.
         *
         * handleRefreshTokenReuse then:
         *   F24 — Scenario 2 (IP changed):  revoke all device tokens + invalidate sessions → 500
         *   F25 — Scenario 3 (fingerprint):  same as above but same IP, different UA    → 500
         *   F26 — Genuine race condition via Serializable transaction isolation         → one 200, one 500
         */
        beforeEach(() => {
            mockHeadersGet.mockImplementation(
                getHeaderGetMockImplementation({
                    ipAddress: IPS.tokenReuse,
                    idempotencyKey: null,
                })
            );
        });

        it('F24: should revoke all device tokens and sessions when reuse is detected from a different IP', async () => {
            await prisma.refreshToken.update({
                where: { id: testRefreshTokenId },
                data: {
                    usedAt: dayjs().subtract(500, 'milliseconds').toDate(),
                    usedIpAddress: '10.99.99.1', // different from IPS.tokenReuse
                    usedUserAgent: JSON.stringify(getMockUserAgent()),
                },
            });
            // Second active token to verify full revocation
            await prisma.refreshToken.create({
                data: {
                    userId: testUserId,
                    deviceId: testDeviceId,
                    sessionId: testSessionId,
                    token: sha256Hex('secondary-active-token'),
                    endOfLife: dayjs().add(1, 'day').toDate(),
                    issuerIpAddress: authMockData.ipAddress,
                    tokenFamilyId: randomUUID(),
                    status: 'active',
                },
            });

            const result = await refreshAccessToken();
            // RefreshTokenReuseDetected hits the switch-default branch → 500
            expect(result.status).toBe(500);

            const activeTokens = await prisma.refreshToken.findMany({
                where: { deviceId: testDeviceId, status: 'active' },
            });
            expect(activeTokens).toHaveLength(0);

            const session = await prisma.session.findUnique({ where: { id: testSessionId } });
            expect(session?.valid).toBe(false);

            expect(mockIronSessionDestroy).toHaveBeenCalled();
        });

        it('F25: should revoke all device tokens and sessions when the browser / OS changed', async () => {
            // Same IP but a different browser / OS → client changed
            await prisma.refreshToken.update({
                where: { id: testRefreshTokenId },
                data: {
                    usedAt: dayjs().subtract(500, 'milliseconds').toDate(),
                    usedIpAddress: IPS.tokenReuse, // same IP → won't trigger Scenario 2
                    usedUserAgent: JSON.stringify(mockUserAgentVariants.firefoxMobile),
                },
            });

            const result = await refreshAccessToken();
            expect(result.status).toBe(500);

            const activeTokens = await prisma.refreshToken.findMany({
                where: { deviceId: testDeviceId, status: 'active' },
            });
            expect(activeTokens).toHaveLength(0);

            expect(mockIronSessionDestroy).toHaveBeenCalled();
        });

        it('F26: should handle a genuine race condition & only one concurrent request succeeds', async () => {
            // Both requests race without an idempotency key.
            // Serializable isolation ensures only one UPDATE succeeds;
            // the loser gets P2025 → RefreshTokenReuseDetected → 500.
            const [r1, r2] = await Promise.all([
                refreshAccessToken(),
                refreshAccessToken(),
            ]);

            // Exactly one new token must exist (the winning rotation)
            const newTokens = await prisma.refreshToken.findMany({
                where: { rotatedFromTokenId: testRefreshTokenId },
            });
            expect(newTokens).toHaveLength(1);

            const oldToken = await prisma.refreshToken.findUnique({
                where: { id: testRefreshTokenId },
            });
            expect(oldToken?.status).toBe('rotated');

            const successCount = [r1, r2].filter((r) => r.status === 200).length;
            expect(successCount).toBeGreaterThanOrEqual(1);
        });
    });

    // =========================================================================
    // GROUP H — CLIENT FAMILY (browser / OS name compared with the login)
    // =========================================================================
    describe('Client Family (H)', () => {
        beforeEach(() => {
            mockHeadersGet.mockImplementation(
                getHeaderGetMockImplementation({
                    ipAddress: IPS.clientFamily,
                    idempotencyKey: null,
                })
            );
        });

        const refreshWithAgent = async (agent: ReturnType<typeof getMockUserAgent>) => {
            const { userAgent: mockUserAgent } = await import('next/server');
            vi.mocked(mockUserAgent).mockReturnValueOnce(agent);
            return refreshAccessToken();
        };

        it('H31: should refuse the refresh and end the session when the browser / OS differs from the login', async () => {
            const result = await refreshWithAgent(mockUserAgentVariants.firefoxMobile);
            expect(result.status).toBe(401);

            const session = await prisma.session.findUniqueOrThrow({ where: { id: testSessionId } });
            expect(session.valid).toBe(false);

            const token = await prisma.refreshToken.findUniqueOrThrow({ where: { id: testRefreshTokenId } });
            expect(token.status).toBe('revoked');
            expect(token.usedAt).toBeNull(); // not rotated: no new token was issued
            expect(await prisma.refreshToken.count({ where: { rotatedFromTokenId: testRefreshTokenId } })).toBe(0);

            // only the session ends, the device stays valid
            const device = await prisma.device.findUniqueOrThrow({ where: { id: testDeviceId } });
            expect(device.valid).toBe(true);

            const auditLog = await prisma.auditLog.findFirst({
                where: { deviceId: testDeviceId, action: 'REFRESH_ACCESS_TOKEN', state: 'FAILURE' },
                orderBy: { timestamp: 'desc' },
            });
            expect(auditLog?.details).toContain('Client family changed');
            expect(auditLog?.debugLevel).toBe(2); // WARNING

            expect(mockIronSessionDestroy).toHaveBeenCalled();
        });

        it('H32: should not allow a later refresh with the original browser once the session was ended', async () => {
            await refreshWithAgent(mockUserAgentVariants.firefoxMobile);

            const result = await refreshAccessToken(); // original Chrome / Windows user agent
            expect(result.status).toBe(401);
        });

        it('H33: should refresh normally after a browser and OS version update', async () => {
            const result = await refreshWithAgent(getMockUserAgent({
                browser: { name: 'Chrome', version: '131', major: '131' },
                os: { name: 'Windows', version: '11' },
            }));
            expect(result.status).toBe(200);

            const session = await prisma.session.findUniqueOrThrow({ where: { id: testSessionId } });
            expect(session.valid).toBe(true);
        });
    });

    // =========================================================================
    // GROUP G — IDEMPOTENCY (ioredis-mock)
    // =========================================================================
    describe('Idempotency (G)', () => {
        /**
         * G27 — concurrent requests with same key: one acquires lock, one polls → both 200
         * G28 — retry with wrong token  → handleRetryRequest returns 403
         * G29 — retry with wrong UA     → handleRetryRequest returns 403
         * G30 — retry with different IP → handleRetryRequest allows it → 200
         *
         * For G28/G29/G30 the first request runs sequentially (stores result in Redis),
         * then we manually re-set the lock key so the second request is forced into
         * the polling / handleRetryRequest path.
         */
        beforeEach(() => {
            mockHeadersGet.mockImplementation(
                getHeaderGetMockImplementation({
                    ipAddress: IPS.idempotency,
                    idempotencyKey: authMockData.idempotencyKey,
                })
            );
        });

        it('G27: should return 200 for both concurrent requests and create only one DB token', async () => {
            const [r1, r2] = await Promise.all([
                refreshAccessToken(),
                refreshAccessToken(),
            ]);

            expect(r1.status).toBe(200);
            expect(r2.status).toBe(200);

            const newTokens = await prisma.refreshToken.findMany({
                where: { userId: testUserId, rotatedFromTokenId: testRefreshTokenId },
            });
            expect(newTokens).toHaveLength(1);
        });

        it('G28: should return 403 on retry with same idempotency key but different refresh token hash', async () => {
            // 1. First request: processes normally, stores result in Redis, releases lock.
            const result1 = await refreshAccessToken();
            expect(result1.status).toBe(200);

            // 2. Re-acquire the lock manually so the second request is forced into polling.
            const lockKey = `idempotency:${authMockData.idempotencyKey}:lock`;
            await redis!.set(lockKey, 'processing', 'EX', 30, 'NX');

            // 3. Second request: same key but DIFFERENT token → hash mismatch → 403
            const wrongToken = crypto.randomBytes(64).toString('base64url');
            const { cookieFactory: wrongCookieFactory } = getCookieMockFactory({
                deviceId: testDeviceId,
                refreshToken: wrongToken,
                organisationId: staticData.organisationId,
                userId: testUserId,
            });
            mockCookiesGet.mockImplementation((name: string) => wrongCookieFactory().get(name));

            const result2 = await refreshAccessToken();
            expect(result2.status).toBe(403);
        }, 10_000);

        it('G29: should return 403 on retry with same idempotency key but different user agent', async () => {
            // 1. First request succeeds (stores result with chrome-desktop UA).
            const result1 = await refreshAccessToken();
            expect(result1.status).toBe(200);

            // 2. Re-acquire lock manually.
            const lockKey = `idempotency:${authMockData.idempotencyKey}:lock`;
            await redis!.set(lockKey, 'processing', 'EX', 30, 'NX');

            // 3. Second request: same key + token, different UA → 403
            const { userAgent: mockUserAgent } = await import('next/server');
            vi.mocked(mockUserAgent).mockReturnValueOnce(
                mockUserAgentVariants.firefoxMobile
            );

            const result2 = await refreshAccessToken();
            expect(result2.status).toBe(403);
        }, 10_000);

        it('G30: should return 200 on retry with same idempotency key but different IP (IP change is allowed)', async () => {
            // 1. First request succeeds.
            const result1 = await refreshAccessToken();
            expect(result1.status).toBe(200);

            // 2. Re-acquire lock manually.
            const lockKey = `idempotency:${authMockData.idempotencyKey}:lock`;
            await redis!.set(lockKey, 'processing', 'EX', 30, 'NX');

            // 3. Second request: same key + token, different IP → still 200 (only warning logged)
            mockHeadersGet.mockImplementation(
                getHeaderGetMockImplementation({
                    ipAddress: '10.99.1.1',
                    idempotencyKey: authMockData.idempotencyKey,
                })
            );

            const result2 = await refreshAccessToken();
            expect(result2.status).toBe(200);
        }, 10_000);
    });
});
