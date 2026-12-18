import { generateChallengeSecret, generateEmailCode, parseChallengeCookie } from "./challenge";

describe('parseChallengeCookie', () => {
    const id = 'c0e1f6a4-3b39-4f35-9a1f-6f1d6a0b7c11';
    const secret = generateChallengeSecret();

    it('parses `<id>.<secret>`', () => {
        expect(parseChallengeCookie(`${id}.${secret}`)).toEqual({ id, secret });
    });

    it.each([
        ['missing value', undefined],
        ['empty value', ''],
        ['no separator', `${id}${secret}`],
        ['id is not a uuid', `not-a-uuid.${secret}`],
        ['secret too short', `${id}.abc`],
        ['secret with invalid characters', `${id}.${'+'.repeat(43)}`],
        ['additional part', `${id}.${secret}.extra`],
    ])('returns null for a malformed cookie: %s', (_, value) => {
        expect(parseChallengeCookie(value)).toBeNull();
    });
});

describe('generateChallengeSecret', () => {
    it('creates a 43 character base64url secret', () => {
        expect(generateChallengeSecret()).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(generateChallengeSecret()).not.toBe(generateChallengeSecret());
    });
});

describe('generateEmailCode', () => {
    it('always creates 6 digits, including leading zeros', () => {
        for (let i = 0; i < 500; i++) {
            expect(generateEmailCode()).toMatch(/^\d{6}$/);
        }
    });
});
