import { generateSecret, sha256Hash, sha256HashMatches } from "./crypto";

describe('generateSecret', () => {
    it('generates a random 43 char base64url secret by default (32 bytes)', () => {
        const a = generateSecret();
        const b = generateSecret();
        expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(a).not.toEqual(b);
    });

    it('generates a secret of the given byte length', () => {
        // 64 bytes base64url without padding: 86 chars (refresh token)
        expect(generateSecret(64)).toMatch(/^[A-Za-z0-9_-]{86}$/);
    });
});

describe('sha256Hash', () => {
    it('returns the same 64 char hex hash for the same input', () => {
        const hash = sha256Hash('test-token-123');
        expect(hash).toMatch(/^[0-9a-f]{64}$/);
        expect(sha256Hash('test-token-123')).toBe(hash);
    });

    it('returns different hashes for different inputs', () => {
        expect(sha256Hash('token-1')).not.toBe(sha256Hash('token-2'));
    });

    it('does not contain the plaintext', () => {
        const secret = generateSecret();
        expect(sha256Hash(secret)).not.toContain(secret);
    });
});

describe('sha256HashMatches', () => {
    it('matches the hash of the same value', () => {
        expect(sha256HashMatches('123456', sha256Hash('123456'))).toBe(true);
    });

    it('rejects a different value', () => {
        expect(sha256HashMatches('123457', sha256Hash('123456'))).toBe(false);
    });

    it('rejects a stored hash of a different length without throwing', () => {
        expect(sha256HashMatches('123456', 'abc')).toBe(false);
    });
});
