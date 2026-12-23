import { revokedTokenData } from './revocation';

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
