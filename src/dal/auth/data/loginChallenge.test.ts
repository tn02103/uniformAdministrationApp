import { generateSecret } from "../shared/crypto";
import { generateEmailCode, parseChallengeCookie } from "./loginChallenge";

describe('parseChallengeCookie', () => {
    const id = 'c0e1f6a4-3b39-4f35-9a1f-6f1d6a0b7c11';
    const secret = generateSecret();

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

describe('generateEmailCode', () => {
    it('always creates 6 digits, including leading zeros', () => {
        for (let i = 0; i < 500; i++) {
            expect(generateEmailCode()).toMatch(/^\d{6}$/);
        }
    });
});
