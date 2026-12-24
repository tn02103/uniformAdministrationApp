/**
 * Retry logic of the Serializable transaction (mocked Prisma).
 * Rotation and re-issue are covered by refresh/refreshAccessToken.integration.test.ts against a real database.
 */

import { prisma } from '@/lib/db';
import { AuthConfig } from './config';
import { isSerializationFailure, runSerializableTransaction } from './transaction';

const mockTransaction = vi.mocked(prisma.$transaction);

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
