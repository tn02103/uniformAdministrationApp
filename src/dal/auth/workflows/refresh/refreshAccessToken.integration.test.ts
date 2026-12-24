/**
 * Integration tests for the refresh-token rotation and reuse detection (#494), against a real PostgreSQL database.
 *
 * Mocked:
 *  - next/headers, next/server: no Next.js request context in tests. Every request runs in its own
 *    AsyncLocalStorage context (`send`), so parallel requests get their own cookies and headers.
 *  - @/lib/ironSession (setup file): spy on save/destroy
 *  - the developer email: assert how often it is sent
 *
 * Not mocked: Prisma, the issuance gate (except one test), the reuse decision, rotation and re-issue.
 *
 * Every test uses its own client IP: the IP limiter keeps its state in memory for the whole file.
 */
import type { DeviceIdsCookie } from '@/dal/auth/data/device';
import type { UserAgent } from '@/dal/auth/shared/request';
import dayjs from '@/lib/dayjs';
import { prisma } from '@/lib/db';
import { getIronSession } from '@/lib/ironSession';
import { sendRefreshTokenReuseConfirmedEmail } from '@/lib/email/refreshTokenReuseConfirmed';
import crypto, { randomUUID } from 'crypto';
import { minutesApart } from '../../../../../vitest/helpers/dateHelpers';
import { staticData } from '../../../../../vitest/setup-dal-integration';
import { authMockData, getMockUserAgent, mockUserAgentVariants } from '../../__testHelpers__/mockData';
import { AuthConfig } from '../../shared/config';
import { sha256Hash } from '../../shared/crypto';
import { LogDebugLevel } from '../../shared/LogDebugLevel.enum';
import { __resetReuseAlertThrottleForTests } from '../../shared/limits';
import { refreshAccessToken } from './refreshAccessToken';
import { verifyIssuanceGate } from './issuanceGate';

// ===== REQUEST CONTEXT =====
type Client = {
    refreshToken: string | null;
    deviceCookie: DeviceIdsCookie | null;
    idempotencyKey: string | null;
    attempt: number | null;
    ipAddress: string;
    agent: UserAgent;
    /** cookies the response set, by name */
    setCookies: Record<string, { value: string; options: Record<string, unknown> }>;
};

const { requestContext } = vi.hoisted(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { AsyncLocalStorage } = require('node:async_hooks');
    return { requestContext: new AsyncLocalStorage() };
});
const currentClient = () => requestContext.getStore() as Client;

vi.mock('next/headers', async () => {
    const { AuthConfig } = await import('../../shared/config');
    return {
        cookies: vi.fn(async () => {
            const client = currentClient();
            return {
                get: (name: string) => {
                    if (name === AuthConfig.refreshTokenCookie && client.refreshToken) return { name, value: client.refreshToken };
                    if (name === AuthConfig.deviceCookie && client.deviceCookie) return { name, value: JSON.stringify(client.deviceCookie) };
                    return undefined;
                },
                set: (name: string, value: string, options: Record<string, unknown>) => {
                    client.setCookies[name] = { value, options };
                },
            };
        }),
        headers: vi.fn(async () => {
            const client = currentClient();
            return {
                get: (name: string) => {
                    switch (name) {
                        case 'true-client-ip': return client.ipAddress;
                        case 'x-idempotency-key': return client.idempotencyKey;
                        case 'x-refresh-attempt': return client.attempt === null ? null : String(client.attempt);
                        default: return null;
                    }
                },
            };
        }),
    };
});
vi.mock('next/server', () => ({
    userAgent: vi.fn(() => currentClient().agent),
}));
vi.mock('@/lib/email/refreshTokenReuseConfirmed', () => ({
    sendRefreshTokenReuseConfirmedEmail: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('./issuanceGate', async (importOriginal) => {
    const original = await importOriginal<typeof import('./issuanceGate')>();
    return { verifyIssuanceGate: vi.fn(original.verifyIssuanceGate) };
});

const mockSendReuseEmail = vi.mocked(sendRefreshTokenReuseConfirmedEmail);
const mockGetIronSession = vi.mocked(getIronSession);
const mockIronSessionSave = vi.fn();
const mockIronSessionDestroy = vi.fn();

let ipCounter = 0;
const nextIp = () => `10.94.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`;

describe('refreshAccessToken (#494)', () => {
    const userId = staticData.ids.userIds[0];
    const organisationId = staticData.organisationId;
    let deviceId: string;
    let sessionId: string;
    let familyId: string;
    /** plaintext of the first token of the chain */
    let t0: string;
    let t0Id: string;

    const newClient = (overrides: Partial<Client> = {}): Client => ({
        refreshToken: t0,
        deviceCookie: {
            lastUsed: {
                deviceId,
                deviceSecret: authMockData.deviceSecret,
                organisationId,
                userId,
                lastUsedAt: new Date().toISOString(),
            },
            otherAccounts: [],
        },
        idempotencyKey: randomUUID(),
        attempt: 1,
        ipAddress: nextIp(),
        agent: getMockUserAgent(),
        setCookies: {},
        ...overrides,
    });

    /** Sends one refresh request. On 200 the client's cookie jar is updated with the new refresh token. */
    const send = async (client: Client) => {
        client.setCookies = {};
        const result = await requestContext.run(client, () => refreshAccessToken());
        const newToken = client.setCookies[AuthConfig.refreshTokenCookie]?.value;
        if (result.status === 200 && newToken) {
            client.refreshToken = newToken;
        }
        return result;
    };

    const findToken = (plaintext: string) => prisma.refreshToken.findUniqueOrThrow({ where: { token: sha256Hash(plaintext) } });
    const familyTokens = () => prisma.refreshToken.findMany({ where: { tokenFamilyId: familyId }, orderBy: { issuedAt: 'asc' } });
    const getSession = () => prisma.session.findUniqueOrThrow({ where: { id: sessionId } });
    /** moves the rotation of a token into the past (the windows are checked against the database time) */
    const backdateRotation = (plaintext: string, seconds: number) => prisma.refreshToken.update({
        where: { token: sha256Hash(plaintext) },
        data: { usedAt: dayjs().subtract(seconds, 'seconds').toDate() },
    });
    // AuditLog.timestamp is written by the database default: compare by order, not with the app clock
    const auditEntries = () => prisma.auditLog.findMany({
        where: { userId, action: 'REFRESH_ACCESS_TOKEN' },
        orderBy: { timestamp: 'asc' },
    });
    const lastAudit = async () => (await auditEntries()).at(-1);

    /** Rotates T0 → T1 with the given client and returns the plaintext of T1 */
    const rotateOnce = async (client: Client) => {
        const result = await send(client);
        expect(result.status).toBe(200);
        return client.refreshToken!;
    };

    beforeEach(async () => {
        vi.clearAllMocks();
        await __resetReuseAlertThrottleForTests(userId);
        await prisma.auditLog.deleteMany({ where: { userId, action: 'REFRESH_ACCESS_TOKEN' } });
        mockGetIronSession.mockResolvedValue({
            user: undefined,
            sessionId: undefined,
            save: mockIronSessionSave,
            destroy: mockIronSessionDestroy,
            updateConfig: vi.fn(),
        } as unknown as Awaited<ReturnType<typeof getIronSession>>);

        deviceId = randomUUID();
        familyId = randomUUID();
        t0 = crypto.randomBytes(64).toString('base64url');
        const device = await prisma.device.create({
            include: { sessions: true },
            data: {
                id: deviceId,
                userId,
                name: 'Test Device',
                secretHash: authMockData.deviceSecretHash,
                lastUsedAt: new Date(),
                lastIpAddress: authMockData.ipAddress,
                userAgent: JSON.stringify(authMockData.userAgent),
                sessions: {
                    create: {
                        userId,
                        mfaUsed: false,
                        absoluteEOL: dayjs().add(30, 'days').toDate(),
                        lastUsedAt: dayjs().subtract(1, 'minute').toDate(),
                        lastLoginAt: new Date(),
                        lastIpAddress: authMockData.ipAddress,
                        userAgent: JSON.stringify(authMockData.userAgent),
                    },
                },
            },
        });
        sessionId = device.sessions[0].id;
        const token = await prisma.refreshToken.create({
            data: {
                userId,
                deviceId,
                sessionId,
                token: sha256Hash(t0),
                endOfLife: dayjs().add(7, 'days').toDate(),
                issuerIpAddress: authMockData.ipAddress,
                tokenFamilyId: familyId,
                status: 'active',
            },
        });
        t0Id = token.id;
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await prisma.user.update({ where: { id: userId }, data: { active: true, failedLoginCount: 0, recDelete: null } });
        await prisma.refreshToken.deleteMany({ where: { deviceId } });
        await prisma.session.deleteMany({ where: { deviceId } });
        await prisma.device.delete({ where: { id: deviceId } });
    });

    // =========================================================================
    describe('lookup and device check', () => {
        it('looks the token up by its hash and refuses an unknown token: cookie cleared, 401, AUDIT INFO', async () => {
            const client = newClient({ refreshToken: crypto.randomBytes(64).toString('base64url') });

            const result = await send(client);

            expect(result.status).toBe(401);
            expect(client.setCookies[AuthConfig.refreshTokenCookie]).toEqual({
                value: '',
                options: expect.objectContaining({ maxAge: 0, path: '/api/auth/refresh' }),
            });
            expect(mockIronSessionDestroy).toHaveBeenCalled();
            const audit = await prisma.auditLog.findFirst({
                where: { action: 'REFRESH_ACCESS_TOKEN', ipAddress: client.ipAddress },
            });
            expect(audit).toMatchObject({ debugLevel: LogDebugLevel.INFO, details: expect.stringContaining('unknown') });
        });

        it('refuses a request without refresh cookie', async () => {
            const result = await send(newClient({ refreshToken: null }));
            expect(result.status).toBe(401);
        });

        it('answers 400 for malformed refresh headers and changes nothing', async () => {
            const result = await send(newClient({ idempotencyKey: 'not-a-uuid' }));

            expect(result.status).toBe(400);
            expect((await findToken(t0)).status).toBe('active');
        });

        it.each([
            ['a wrong device secret', (c: Client) => { c.deviceCookie!.lastUsed.deviceSecret = 'd3Jvbmctc2VjcmV0LXdyb25nLXNlY3JldC13cm9uZy1zZWNyZXQ'; }],
            ['another device', (c: Client) => { c.deviceCookie!.lastUsed.deviceId = randomUUID(); }],
            ['another user', (c: Client) => { c.deviceCookie!.lastUsed.userId = staticData.ids.userIds[1]; }],
            ['no device cookie', (c: Client) => { c.deviceCookie = null; }],
        ])('refuses %s before the status handling: 401, AUDIT WARNING, nothing revoked', async (_, change) => {
            const client = newClient();
            change(client);

            const result = await send(client);

            expect(result.status).toBe(401);
            expect(await lastAudit()).toMatchObject({ debugLevel: LogDebugLevel.WARNING, details: expect.stringContaining('Device validation failed') });
            expect((await findToken(t0)).status).toBe('active');
            expect((await getSession()).valid).toBe(true);
        });

        it('checks the device before the status: a rotated token with a wrong device secret is not treated as reuse', async () => {
            await rotateOnce(newClient());
            await backdateRotation(t0, 60);
            const thief = newClient();
            thief.deviceCookie!.lastUsed.deviceSecret = 'd3Jvbmctc2VjcmV0LXdyb25nLXNlY3JldC13cm9uZy1zZWNyZXQ';

            expect((await send(thief)).status).toBe(401);
            expect((await getSession()).valid).toBe(true);
        });
    });

    // =========================================================================
    describe('rotation', () => {
        it('rotates the token, records key and attempt and sets cookie and access token after the commit', async () => {
            const client = newClient({ attempt: 3 });

            const result = await send(client);

            expect(result).toEqual({ status: 200, message: expect.any(String) });
            const old = await prisma.refreshToken.findUniqueOrThrow({ where: { id: t0Id } });
            expect(old).toMatchObject({
                status: 'rotated',
                rotationKeyHash: sha256Hash(client.idempotencyKey!),
                rotationAttempt: 3,
                usedIpAddress: client.ipAddress,
            });
            expect(old.usedAt).not.toBeNull();

            const successor = await findToken(client.refreshToken!);
            expect(successor).toMatchObject({ status: 'active', tokenFamilyId: familyId, rotatedFromTokenId: t0Id, usedAt: null });
            expect(minutesApart(successor.endOfLife, dayjs().add(7, 'days'))).toBeLessThanOrEqual(1);
            expect(client.setCookies[AuthConfig.refreshTokenCookie].options).toMatchObject({
                httpOnly: true, secure: true, sameSite: 'strict', path: '/api/auth/refresh',
            });
            expect(mockIronSessionSave).toHaveBeenCalled();

            // not audit-logged, only Session.lastUsedAt
            expect(minutesApart((await getSession()).lastUsedAt, dayjs())).toBeLessThanOrEqual(1);
            expect(await auditEntries()).toHaveLength(0);
        });

        it('keeps the token family over consecutive rotations', async () => {
            const client = newClient();
            await rotateOnce(client);
            client.idempotencyKey = randomUUID();
            await rotateOnce(client);

            const tokens = await familyTokens();
            expect(tokens.map(t => t.status)).toEqual(['rotated', 'rotated', 'active']);
        });

        it('stores the rotation without key for a request without key headers', async () => {
            await rotateOnce(newClient({ idempotencyKey: null, attempt: null }));

            const old = await prisma.refreshToken.findUniqueOrThrow({ where: { id: t0Id } });
            expect(old).toMatchObject({ status: 'rotated', rotationKeyHash: null, rotationAttempt: null });
        });

        it('rolls back the rotation when the transaction fails: the token stays unchanged', async () => {
            // a row that already claims rotatedFromTokenId = T0 makes the creation of the successor fail (unique index)
            await prisma.refreshToken.create({
                data: {
                    userId, deviceId, sessionId,
                    token: sha256Hash(randomUUID()),
                    endOfLife: dayjs().add(1, 'day').toDate(),
                    issuerIpAddress: authMockData.ipAddress,
                    tokenFamilyId: randomUUID(),
                    rotatedFromTokenId: t0Id,
                    ...{ status: 'revoked', revokedReason: 'LOGOUT', revokedAt: new Date() },
                },
            });

            await expect(send(newClient())).rejects.toThrow();

            const old = await prisma.refreshToken.findUniqueOrThrow({ where: { id: t0Id } });
            expect(old).toMatchObject({ status: 'active', usedAt: null, rotationKeyHash: null });
        });

        it('re-reads Session.valid in the transaction: a logout between gate and commit wins', async () => {
            vi.mocked(verifyIssuanceGate).mockImplementationOnce(async () => {
                await prisma.session.update({ where: { id: sessionId }, data: { valid: false } });
                return null;
            });

            const result = await send(newClient());

            expect(result.status).toBe(401);
            expect(await prisma.refreshToken.findUniqueOrThrow({ where: { id: t0Id } })).toMatchObject({ status: 'active', usedAt: null });
            expect(await familyTokens()).toHaveLength(1);
        });

        it('retries the transaction once on a serialization failure (P2034)', async () => {
            const transaction = prisma.$transaction.bind(prisma);
            const spy = vi.spyOn(prisma, '$transaction')
                .mockRejectedValueOnce(Object.assign(new Error('write conflict'), { code: 'P2034' }))
                .mockImplementation(transaction as never);

            const result = await send(newClient());

            expect(result.status).toBe(200);
            expect(spy).toHaveBeenCalledTimes(2);
            expect((await familyTokens()).map(t => t.status)).toEqual(['rotated', 'active']);
        });

        it('answers 503 with AUDIT WARNING when the transaction still fails after the retry, token unchanged', async () => {
            vi.spyOn(prisma, '$transaction').mockRejectedValue(Object.assign(new Error('write conflict'), { code: 'P2034' }));

            const result = await send(newClient());

            expect(result.status).toBe(503);
            vi.mocked(prisma.$transaction).mockRestore();
            expect(await lastAudit()).toMatchObject({ debugLevel: LogDebugLevel.WARNING, details: expect.stringContaining('still failing') });
            expect((await findToken(t0)).status).toBe('active');
        });

        it('concurrent refresh with different keys: one 200, one 409 RETRY, nothing revoked', async () => {
            const [a, b] = await Promise.all([send(newClient()), send(newClient())]);

            expect([a.status, b.status].sort()).toEqual([200, 409]);
            expect([a, b].find(r => r.status === 409)?.code).toBe('RETRY');
            expect((await familyTokens()).map(t => t.status)).toEqual(['rotated', 'active']);
            expect((await getSession()).valid).toBe(true);
        });
    });

    // =========================================================================
    describe('issuance gate', () => {
        it('refuses a revoked session: 401 INFO, token unchanged', async () => {
            await prisma.session.update({ where: { id: sessionId }, data: { valid: false } });

            expect((await send(newClient())).status).toBe(401);
            expect(await lastAudit()).toMatchObject({ debugLevel: LogDebugLevel.INFO, details: 'Session has been revoked' });
            expect((await findToken(t0)).status).toBe('active');
        });

        it('ends a session past its absolute end of life (SESSION_EXPIRED)', async () => {
            await prisma.session.update({ where: { id: sessionId }, data: { absoluteEOL: dayjs().subtract(1, 'minute').toDate() } });

            expect((await send(newClient())).status).toBe(401);
            expect(await findToken(t0)).toMatchObject({ status: 'revoked', revokedReason: 'SESSION_EXPIRED' });
            expect((await getSession()).valid).toBe(false);
        });

        it('ends an inactive session without enough remaining lifetime (SESSION_EXPIRED)', async () => {
            await prisma.session.update({
                where: { id: sessionId },
                data: { lastUsedAt: dayjs().subtract(2, 'hours').toDate(), absoluteEOL: dayjs().add(60, 'minutes').toDate() },
            });

            expect((await send(newClient())).status).toBe(401);
            expect(await findToken(t0)).toMatchObject({ status: 'revoked', revokedReason: 'SESSION_EXPIRED' });
        });

        it('ends the session of a user locked during the session (USER_LOCKED, WARNING)', async () => {
            await prisma.user.update({ where: { id: userId }, data: { active: false, failedLoginCount: 10 } });

            expect((await send(newClient())).status).toBe(401);
            expect(await findToken(t0)).toMatchObject({ status: 'revoked', revokedReason: 'USER_LOCKED' });
            expect(await lastAudit()).toMatchObject({ debugLevel: LogDebugLevel.WARNING });
        });

        it.each([
            ['deactivated', { active: false }],
            ['deleted', { recDelete: new Date() }],
        ])('ends the session of a %s user (USER_DEACTIVATED, INFO)', async (_, data) => {
            await prisma.user.update({ where: { id: userId }, data });

            expect((await send(newClient())).status).toBe(401);
            expect(await findToken(t0)).toMatchObject({ status: 'revoked', revokedReason: 'USER_DEACTIVATED' });
            expect(await lastAudit()).toMatchObject({ debugLevel: LogDebugLevel.INFO });
        });

        it('does not refuse a user with failed logins below the lockout (#512)', async () => {
            await prisma.user.update({ where: { id: userId }, data: { failedLoginCount: 6 } });

            expect((await send(newClient())).status).toBe(200);
        });

        it('ends the session on a browser / OS family change (CLIENT_FAMILY_CHANGED, WARNING)', async () => {
            expect((await send(newClient({ agent: mockUserAgentVariants.firefoxMobile }))).status).toBe(401);

            expect(await findToken(t0)).toMatchObject({ status: 'revoked', revokedReason: 'CLIENT_FAMILY_CHANGED' });
            expect((await getSession()).valid).toBe(false);
            expect(await lastAudit()).toMatchObject({ debugLevel: LogDebugLevel.WARNING });
        });
    });

    // =========================================================================
    describe('revoked, replaced and expired tokens', () => {
        it('refuses a revoked token with AUDIT INFO and revokes nothing else', async () => {
            await prisma.refreshToken.update({ where: { id: t0Id }, data: { status: 'revoked', revokedReason: 'LOGOUT', revokedAt: new Date() } });

            expect((await send(newClient())).status).toBe(401);
            expect(await lastAudit()).toMatchObject({ debugLevel: LogDebugLevel.INFO, details: expect.stringContaining('LOGOUT') });
            expect(mockSendReuseEmail).not.toHaveBeenCalled();
        });

        it('refuses an expired token with AUDIT INFO', async () => {
            await prisma.refreshToken.update({ where: { id: t0Id }, data: { endOfLife: dayjs().subtract(1, 'minute').toDate() } });

            expect((await send(newClient())).status).toBe(401);
            expect(await lastAudit()).toMatchObject({ debugLevel: LogDebugLevel.INFO, details: expect.stringContaining('expired') });
        });
    });

    // =========================================================================
    describe('grace window', () => {
        it.each([
            ['without key', { idempotencyKey: null, attempt: null }],
            ['with another key', {}],
        ])('answers 409 RETRY for a rotated token presented again %s inside the grace window', async (_, overrides) => {
            await rotateOnce(newClient());

            const result = await send(newClient(overrides));

            expect(result).toMatchObject({ status: 409, code: 'RETRY' });
            expect(await lastAudit()).toMatchObject({ debugLevel: LogDebugLevel.INFO, details: expect.stringContaining('Grace window') });
            expect((await familyTokens()).map(t => t.status)).toEqual(['rotated', 'active']);
            expect((await getSession()).valid).toBe(true);
        });
    });

    // =========================================================================
    describe('reuse decision', () => {
        it('suspected: successor not used yet → family and session revoked quietly (REUSE_SUSPECTED, WARNING, no email)', async () => {
            const t1 = await rotateOnce(newClient());
            await backdateRotation(t0, AuthConfig.refresh.graceWindowSeconds + 1);

            const result = await send(newClient());

            expect(result.status).toBe(401);
            expect(await findToken(t1)).toMatchObject({ status: 'revoked', revokedReason: 'REUSE_SUSPECTED' });
            expect((await findToken(t1)).revokedAt).not.toBeNull();
            expect(await findToken(t0)).toMatchObject({ status: 'rotated' });
            expect((await getSession()).valid).toBe(false);
            expect(await lastAudit()).toMatchObject({ debugLevel: LogDebugLevel.WARNING, details: expect.stringContaining('suspected') });
            expect(mockSendReuseEmail).not.toHaveBeenCalled();
        });

        it('suspected: the old token presented again stays suspected (no escalation by the victim)', async () => {
            await rotateOnce(newClient());
            await backdateRotation(t0, 60);
            await send(newClient());

            expect((await send(newClient())).status).toBe(401);
            expect(await lastAudit()).toMatchObject({ debugLevel: LogDebugLevel.WARNING });
            expect(mockSendReuseEmail).not.toHaveBeenCalled();
        });

        it('escalation: the successor revoked as REUSE_SUSPECTED is presented → CRITICAL, REUSE_DETECTED, one developer email', async () => {
            const attacker = newClient();
            const t1 = await rotateOnce(attacker);
            await backdateRotation(t0, 60);
            expect((await send(newClient())).status).toBe(401); // victim: suspected

            const result = await send(attacker);

            expect(result.status).toBe(401);
            expect(await lastAudit()).toMatchObject({ debugLevel: LogDebugLevel.CRITICAL, details: expect.stringContaining('escalation') });
            const tokens = await familyTokens();
            expect(tokens.every(t => t.status === 'revoked' && t.revokedReason === 'REUSE_DETECTED')).toBe(true);
            expect(mockSendReuseEmail).toHaveBeenCalledTimes(1);
            expect(mockSendReuseEmail).toHaveBeenCalledWith(expect.objectContaining({ userId, tokenFamilyId: familyId, trigger: 'escalation' }));

            // presented again: plain revoked, no second email
            attacker.refreshToken = t1;
            expect((await send(attacker)).status).toBe(401);
            expect(await lastAudit()).toMatchObject({ debugLevel: LogDebugLevel.INFO });
            expect(mockSendReuseEmail).toHaveBeenCalledTimes(1);
        });

        it('confirmed: successor already used for a refresh → CRITICAL, family and session revoked, one developer email', async () => {
            const attacker = newClient();
            await rotateOnce(attacker); // T0 → T1
            attacker.idempotencyKey = randomUUID();
            await rotateOnce(attacker); // T1 → T2
            await backdateRotation(t0, 60);

            const result = await send(newClient()); // victim presents T0

            expect(result.status).toBe(401);
            expect(await lastAudit()).toMatchObject({ debugLevel: LogDebugLevel.CRITICAL, details: expect.stringContaining('confirmed') });
            const tokens = await familyTokens();
            expect(tokens).toHaveLength(3);
            expect(tokens.every(t => t.status === 'revoked' && t.revokedReason === 'REUSE_DETECTED' && t.revokedAt)).toBe(true);
            expect((await getSession()).valid).toBe(false);
            expect(mockSendReuseEmail).toHaveBeenCalledWith(expect.objectContaining({ tokenFamilyId: familyId, trigger: 'successorUsed' }));

            // once per family
            await send(newClient());
            expect((await send(attacker)).status).toBe(401);
            expect(mockSendReuseEmail).toHaveBeenCalledTimes(1);
        });
    });

    // =========================================================================
    describe('developer email throttle', () => {
        /** Rotates a token of a second family in the same session and marks its successor as used (confirmed reuse on the key retry) */
        const prepareConfirmedReuse = async (plaintext: string) => {
            const client = newClient({ refreshToken: plaintext });
            await rotateOnce({ ...client }); // response "lost"
            const successor = await prisma.refreshToken.findFirstOrThrow({ where: { rotatedFrom: { token: sha256Hash(plaintext) } } });
            await prisma.refreshToken.update({ where: { id: successor.id }, data: { status: 'rotated', usedAt: new Date() } });
            return { ...client, attempt: 2 };
        };

        it('sends at most one developer email per user and hour: the second detection is noted in the CRITICAL audit', async () => {
            const tB = crypto.randomBytes(64).toString('base64url');
            await prisma.refreshToken.create({
                data: {
                    userId, deviceId, sessionId,
                    token: sha256Hash(tB),
                    endOfLife: dayjs().add(7, 'days').toDate(),
                    issuerIpAddress: authMockData.ipAddress,
                    tokenFamilyId: randomUUID(),
                    status: 'active',
                },
            });
            const retryA = await prepareConfirmedReuse(t0);
            const retryB = await prepareConfirmedReuse(tB);

            expect((await send(retryA)).status).toBe(401);
            expect(mockSendReuseEmail).toHaveBeenCalledTimes(1);
            expect((await lastAudit())?.details).not.toContain('throttled');

            expect((await send(retryB)).status).toBe(401);
            expect(mockSendReuseEmail).toHaveBeenCalledTimes(1);
            expect(await lastAudit()).toMatchObject({ debugLevel: LogDebugLevel.CRITICAL, details: expect.stringContaining('Developer email throttled') });
        });
    });

    // =========================================================================
    describe('key retry', () => {
        it('re-issues after a lost response: successor replaced, new token from the successor, attempt recorded', async () => {
            const client = newClient();
            const t1 = await rotateOnce({ ...client }); // response lost: the client keeps T0
            client.attempt = 2;

            const result = await send(client);

            expect(result.status).toBe(200);
            const t2 = client.refreshToken!;
            expect(await findToken(t1)).toMatchObject({ status: 'replaced', usedAt: null });
            expect(await findToken(t2)).toMatchObject({ status: 'active', tokenFamilyId: familyId, rotatedFromTokenId: (await findToken(t1)).id });
            expect(await prisma.refreshToken.findUniqueOrThrow({ where: { id: t0Id } })).toMatchObject({ status: 'rotated', rotationAttempt: 2 });
            expect(await auditEntries()).toHaveLength(0);
        });

        it('re-issues again when the re-issued response is lost as well', async () => {
            const client = newClient();
            await rotateOnce({ ...client });
            await rotateOnce({ ...client, attempt: 2 });
            client.attempt = 3;

            expect((await send(client)).status).toBe(200);
            expect((await familyTokens()).map(t => t.status)).toEqual(['rotated', 'replaced', 'replaced', 'active']);
        });

        it('a replaced token presented later is refused with a plain 401 (no reuse)', async () => {
            const client = newClient();
            const t1 = await rotateOnce({ ...client });
            await rotateOnce({ ...client, attempt: 2 });

            expect((await send(newClient({ refreshToken: t1 }))).status).toBe(401);
            expect(await lastAudit()).toMatchObject({ debugLevel: LogDebugLevel.INFO, details: expect.stringContaining('replaced') });
            expect((await getSession()).valid).toBe(true);
        });

        it('answers 409 SUPERSEDED for a late request of an earlier attempt: nothing issued or revoked', async () => {
            const client = newClient({ attempt: 2 });
            await rotateOnce({ ...client });

            const result = await send({ ...client, attempt: 1 });

            expect(result).toMatchObject({ status: 409, code: 'SUPERSEDED' });
            expect(await lastAudit()).toMatchObject({ debugLevel: LogDebugLevel.INFO, details: expect.stringContaining('superseded') });
            expect((await familyTokens()).map(t => t.status)).toEqual(['rotated', 'active']);
        });

        it('answers a plain 401 outside the key retry window: nothing revoked', async () => {
            const client = newClient();
            const t1 = await rotateOnce({ ...client });
            await backdateRotation(t0, AuthConfig.refresh.keyRetryWindowSeconds + 1);

            const result = await send({ ...client, attempt: 2 });

            expect(result.status).toBe(401);
            expect(await lastAudit()).toMatchObject({ debugLevel: LogDebugLevel.INFO, details: expect.stringContaining('outside the limits') });
            expect((await findToken(t1)).status).toBe('active');
            expect((await getSession()).valid).toBe(true);
        });

        it('answers a plain 401 above maxAttemptsPerKey: nothing revoked', async () => {
            const client = newClient();
            const t1 = await rotateOnce({ ...client });

            const result = await send({ ...client, attempt: AuthConfig.refresh.maxAttemptsPerKey + 1 });

            expect(result.status).toBe(401);
            expect((await findToken(t1)).status).toBe('active');
        });

        it.each(['LOGOUT', 'PASSWORD_CHANGE', 'SESSION_EXPIRED'] as const)(
            'answers a plain 401 when the session ended meanwhile (successor revoked as %s): no reuse, nothing else revoked',
            async (revokedReason) => {
                const client = newClient();
                const t1 = await rotateOnce({ ...client }); // response lost
                await prisma.refreshToken.update({ where: { token: sha256Hash(t1) }, data: { status: 'revoked', revokedReason, revokedAt: new Date() } });
                await prisma.session.update({ where: { id: sessionId }, data: { valid: false } });

                const result = await send({ ...client, attempt: 2 });

                expect(result.status).toBe(401);
                expect(await lastAudit()).toMatchObject({ debugLevel: LogDebugLevel.INFO, details: expect.stringContaining(`successor already revoked (${revokedReason})`) });
                expect((await familyTokens()).map(t => [t.status, t.revokedReason])).toEqual([['rotated', null], ['revoked', revokedReason]]);
                expect(mockSendReuseEmail).not.toHaveBeenCalled();
            },
        );

        it('a successor revoked by the reuse detection still goes to the reuse decision', async () => {
            const client = newClient();
            const t1 = await rotateOnce({ ...client });
            await prisma.refreshToken.update({ where: { token: sha256Hash(t1) }, data: { status: 'revoked', revokedReason: 'REUSE_SUSPECTED', revokedAt: new Date() } });

            const result = await send({ ...client, attempt: 2 });

            expect(result.status).toBe(401);
            expect(await lastAudit()).toMatchObject({ debugLevel: LogDebugLevel.WARNING, details: expect.stringContaining('suspected') });
        });

        it('confirms reuse when the successor was already used although the key matches', async () => {
            const client = newClient();
            await rotateOnce({ ...client }); // T0 → T1, response "lost"
            const t1 = (await familyTokens())[1];
            // someone else refreshes with T1
            await prisma.refreshToken.update({ where: { id: t1.id }, data: { status: 'rotated', usedAt: new Date() } });

            const result = await send({ ...client, attempt: 2 });

            expect(result.status).toBe(401);
            expect(await lastAudit()).toMatchObject({ debugLevel: LogDebugLevel.CRITICAL });
            expect(mockSendReuseEmail).toHaveBeenCalledTimes(1);
        });

        it('runs the issuance gate before the re-issue', async () => {
            const client = newClient();
            const t1 = await rotateOnce({ ...client });
            await prisma.user.update({ where: { id: userId }, data: { active: false } });

            const result = await send({ ...client, attempt: 2 });

            expect(result.status).toBe(401);
            expect(await findToken(t1)).toMatchObject({ status: 'revoked', revokedReason: 'USER_DEACTIVATED' });
            expect((await getSession()).valid).toBe(false);
        });
    });
});
