/**
 * Unit Tests for Token Helper Functions
 *
 * Pure helpers and the retry logic of the Serializable transaction (mocked Prisma).
 * Rotation and re-issue are covered by refresh/refreshAccessToken.integration.test.ts against a real database.
 */

import { issueNewAccessToken, isSerializationFailure, revokedTokenData, runSerializableTransaction, sha256Hex } from './helper.tokens';
import { prisma } from '@/lib/db';
import { AuthRole } from '@/lib/AuthRoles';
import { Mock } from 'vitest';
import { AuthConfig } from './config';

const mockTransaction = vi.mocked(prisma.$transaction);

describe('sha256Hex', () => {
    it('should return consistent hex hash for same input', () => {
        const input = 'test-token-123';
        const hash1 = sha256Hex(input);
        const hash2 = sha256Hex(input);

        expect(hash1).toBe(hash2);
        expect(hash1).toHaveLength(64); // SHA-256 produces 64 hex chars
    });

    it('should produce different hashes for different inputs', () => {
        const hash1 = sha256Hex('token-1');
        const hash2 = sha256Hex('token-2');

        expect(hash1).not.toBe(hash2);
    });
});

describe('revokedTokenData', () => {
    it('records status, reason and time of the revocation', () => {
        const at = new Date('2026-12-20T10:00:00Z');
        expect(revokedTokenData('LOGOUT', at)).toEqual({ status: 'revoked', revokedReason: 'LOGOUT', revokedAt: at });
    });

    it('defaults revokedAt to now', () => {
        const before = Date.now();
        const { revokedAt } = revokedTokenData('PASSWORD_CHANGE');
        expect(revokedAt.getTime()).toBeGreaterThanOrEqual(before);
    });
});

describe('isSerializationFailure', () => {
    it.each([
        ['Prisma P2034', { code: 'P2034', message: 'Transaction failed due to a write conflict or a deadlock' }],
        ['Postgres 40001 from the driver adapter', new Error('Error occurred during query execution: code 40001')],
        ['Postgres message', new Error('could not serialize access due to read/write dependencies among transactions')],
    ])('detects %s', (_, error) => {
        expect(isSerializationFailure(error)).toBe(true);
    });

    it.each([
        ['another Prisma error', { code: 'P2025', message: 'Record not found' }],
        ['a plain error', new Error('boom')],
        ['undefined', undefined],
        ['a string', 'P2034'],
    ])('ignores %s', (_, error) => {
        expect(isSerializationFailure(error)).toBe(false);
    });
});

describe('runSerializableTransaction', () => {
    const serializationFailure = Object.assign(new Error('write conflict'), { code: 'P2034' });

    afterEach(() => {
        mockTransaction.mockReset();
        // restore the default behaviour of the setup file: run the callback with the mocked client
        mockTransaction.mockImplementation(((fn: (client: typeof prisma) => unknown) => fn(prisma)) as never);
    });

    it('runs the callback in a Serializable transaction with the configured timeout', async () => {
        mockTransaction.mockResolvedValueOnce('result' as never);

        await expect(runSerializableTransaction(async () => 'result')).resolves.toBe('result');
        expect(mockTransaction).toHaveBeenCalledWith(expect.any(Function), {
            isolationLevel: 'Serializable',
            timeout: AuthConfig.refresh.txTimeoutMs,
        });
    });

    it('retries once on a serialization failure (P2034)', async () => {
        mockTransaction
            .mockRejectedValueOnce(serializationFailure)
            .mockResolvedValueOnce('second try' as never);

        await expect(runSerializableTransaction(async () => 'x')).resolves.toBe('second try');
        expect(mockTransaction).toHaveBeenCalledTimes(1 + AuthConfig.refresh.txRetries);
    });

    it('rethrows the serialization failure when the retry fails as well', async () => {
        mockTransaction.mockRejectedValue(serializationFailure);

        await expect(runSerializableTransaction(async () => 'x')).rejects.toBe(serializationFailure);
        expect(mockTransaction).toHaveBeenCalledTimes(1 + AuthConfig.refresh.txRetries);
    });

    it('does not retry other errors', async () => {
        const error = new Error('boom');
        mockTransaction.mockRejectedValue(error);

        await expect(runSerializableTransaction(async () => 'x')).rejects.toBe(error);
        expect(mockTransaction).toHaveBeenCalledTimes(1);
    });
});

describe('issueNewAccessToken', () => {
    const mockSave = vi.fn();
    const mockIronSession: {
        user?: {
            id: string;
            name: string;
            username: string;
            role: number;
            organisationId: string;
            acronym: string;
        };
        sessionId?: string;
        deviceId?: string;
        save: Mock;
    } = {
        user: undefined,
        sessionId: undefined,
        deviceId: undefined,
        save: mockSave,
    };

    const mockUser = {
        id: 'user-123',
        name: 'John Doe',
        username: 'johndoe',
        role: AuthRole.admin,
        changePasswordOnLogin: false
        // ... other User fields not used by function
    };

    const mockOrganisation = {
        id: 'org-456',
        acronym: 'ACME',
        // ... other Organisation fields not used by function
    };

    beforeEach(() => {
        vi.clearAllMocks();
        mockIronSession.user = undefined;
        mockIronSession.sessionId = undefined;
        mockIronSession.deviceId = undefined;
    });

    it('should set ironSession.user with all required fields', async () => {
        await issueNewAccessToken({
            user: mockUser as never,
            sessionId: 'session-789',
            deviceId: 'device-id-123',
            ironSession: mockIronSession as never,
            organisation: mockOrganisation as never,
        });

        expect(mockIronSession.user).toEqual({
            id: 'user-123',
            name: 'John Doe',
            username: 'johndoe',
            role: AuthRole.admin,
            organisationId: 'org-456',
            acronym: 'ACME',
            changePasswordOnLogin: false,
        });
    });

    it('should set ironSession.sessionId', async () => {
        await issueNewAccessToken({
            user: mockUser as never,
            sessionId: 'session-xyz-123',
            deviceId: 'device-id-123',
            ironSession: mockIronSession as never,
            organisation: mockOrganisation as never,
        });

        expect(mockIronSession.sessionId).toBe('session-xyz-123');
    });

    it('should call ironSession.save()', async () => {
        await issueNewAccessToken({
            user: mockUser as never,
            sessionId: 'session-789',
            deviceId: 'device-id-123',
            ironSession: mockIronSession as never,
            organisation: mockOrganisation as never,
        });

        expect(mockSave).toHaveBeenCalledTimes(1);
    });

    it('should map organisation.acronym to session', async () => {
        const orgWithDifferentAcronym = {
            ...mockOrganisation,
            acronym: 'TEST-ORG',
        };

        await issueNewAccessToken({
            user: mockUser as never,
            sessionId: 'session-789',
            deviceId: 'device-id-123',
            ironSession: mockIronSession as never,
            organisation: orgWithDifferentAcronym as never,
        });

        expect(mockIronSession.user?.acronym).toBe('TEST-ORG');
    });

    it('should handle different user roles correctly', async () => {
        const userWithRole = {
            ...mockUser,
            role: AuthRole.inspector,
        };

        await issueNewAccessToken({
            user: userWithRole as never,
            sessionId: 'session-789',
            deviceId: 'device-id-123',
            ironSession: mockIronSession as never,
            organisation: mockOrganisation as never,
        });

        expect(mockIronSession.user?.role).toBe(AuthRole.inspector);
    });

    it('should be async and await save completion', async () => {
        let saveCompleted = false;
        mockSave.mockImplementation(async () => {
            await new Promise(resolve => setTimeout(resolve, 10));
            saveCompleted = true;
        });

        await issueNewAccessToken({
            user: mockUser as never,
            sessionId: 'session-789',
            deviceId: 'device-id-123',
            ironSession: mockIronSession as never,
            organisation: mockOrganisation as never,
        });

        expect(saveCompleted).toBe(true);
    });
});

