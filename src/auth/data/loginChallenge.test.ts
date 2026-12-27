import { generateSecret } from "../shared/crypto";
import * as LoginChallenges from "./loginChallenge";

describe('LoginChallenges.parseCookie', () => {
    const id = 'c0e1f6a4-3b39-4f35-9a1f-6f1d6a0b7c11';
    const secret = generateSecret();

    it('parses `<id>.<secret>`', () => {
        expect(LoginChallenges.parseCookie(`${id}.${secret}`)).toEqual({ id, secret });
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
        expect(LoginChallenges.parseCookie(value)).toBeNull();
    });
});
