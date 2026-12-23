import dayjs from "@/lib/dayjs";
 
import { AuthRole } from "@/lib/AuthRoles";
import { calculateRefreshTokenEOL, calculateSessionAbsoluteEOL, DeviceIdsCookie, DeviceIdsCookieAccount, getIPAddress, getSessionIdleDays, setDeviceAccountCookie, getDeviceAccountFromCookies, userAgentFamilyChanged } from "./helper";
import { getMockUserAgent } from './__testHelpers__/mockData';

// Mock dependencies
vi.mock('./config', () => ({
    AuthConfig: {
        session: {
            password: { idleDays: 7, absoluteDays: 30 },
            mfa: { idleDays: 30, absoluteDays: 90 },
            adminMaxAbsoluteDays: 30,
        },
        deviceCookie: 'device-ids',
        maxDeviceCookieAccounts: 10,
    },
}));


describe('getDeviceAccountFromCookies', () => {
    const secret = 'a'.repeat(43);
    const userIds = ['c0e1f6a4-3b39-4f35-9a1f-6f1d6a0b7c11', 'd2a6c8b3-7f4e-4c3a-8e2d-1b9f0c5a6e22'];
    const mockAccounts: DeviceIdsCookieAccount[] = [
        { deviceId: 'a5deab1d-66ea-441a-afe0-abedc065d632', deviceSecret: secret, organisationId: '7f81af2e-a2e7-49f4-8fd9-fabb02666e89', userId: userIds[0], lastUsedAt: "2024-02-01T00:00:00.000Z" },
        { deviceId: '94c99203-b041-49e5-ab8b-00b29e29ed62', deviceSecret: secret, organisationId: '5b6322b8-694c-4b31-841a-7eb067c5a3c0', userId: userIds[0], lastUsedAt: "2024-02-05T00:00:00.000Z" },
        { deviceId: '0a310e23-1d1e-44d8-8bfa-cba1d35ef266', deviceSecret: secret, organisationId: '7f81af2e-a2e7-49f4-8fd9-fabb02666e89', userId: userIds[1], lastUsedAt: "2024-02-06T00:00:00.000Z" },
    ];
    const mockCookieList = {
        get: vi.fn()
    }
    beforeEach(() => {
        const mockValue = JSON.stringify(getMockValue());
        mockCookieList.get.mockReturnValue({ value: mockValue });
    });

    const getMockValue = (data?: Partial<DeviceIdsCookie>) => ({
        lastUsed: mockAccounts[0],
        otherAccounts: [mockAccounts[1], mockAccounts[2]],
        ...data,
    });

    it('should return the device account of the user if last used', () => {
        const { account, accountCookie } = getDeviceAccountFromCookies({
            cookieList: mockCookieList as any,
            organisationId: mockAccounts[0].organisationId,
            userId: userIds[0],
        });
        expect(accountCookie).toMatchObject(getMockValue());
        expect(account).toMatchObject(mockAccounts[0]);
    });

    it('should return the device account of the user if not last used', () => {
        const { account, accountCookie } = getDeviceAccountFromCookies({
            cookieList: mockCookieList as any,
            organisationId: mockAccounts[2].organisationId,
            userId: userIds[1],
        });
        expect(accountCookie).toMatchObject(getMockValue());
        expect(account).toMatchObject(mockAccounts[2]);
    });

    it('should not return the account of another user of the same organisation', () => {
        const { account } = getDeviceAccountFromCookies({
            cookieList: mockCookieList as any,
            organisationId: mockAccounts[1].organisationId,
            userId: userIds[1],
        });
        expect(account).toBeNull();
    });

    it('should return null if no matching device account is found', () => {
        const { account, accountCookie } = getDeviceAccountFromCookies({
            cookieList: mockCookieList as any,
            organisationId: "e9571df7-d644-442e-aaa4-6e856a1ede73",
            userId: userIds[0],
        });
        expect(accountCookie).toMatchObject(getMockValue());
        expect(account).toBeNull();
    });

    it('should return null if cookieList is empty', () => {
        mockCookieList.get.mockReturnValueOnce(null);
        const { account, accountCookie } = getDeviceAccountFromCookies({
            cookieList: mockCookieList as any,
            organisationId: mockAccounts[0].organisationId,
            userId: userIds[0],
        });
        expect(accountCookie).toBeNull();
        expect(account).toBeNull();
    });

    it('should return no account if organisationId or userId is missing', () => {
        const withoutBoth = getDeviceAccountFromCookies({ cookieList: mockCookieList as any });
        const withoutUser = getDeviceAccountFromCookies({ cookieList: mockCookieList as any, organisationId: mockAccounts[0].organisationId });
        expect(withoutBoth.accountCookie).toMatchObject(getMockValue());
        expect(withoutBoth.account).toBeNull();
        expect(withoutUser.account).toBeNull();
    });

    it.each([
        ['invalid json', '{not-json'],
        ['wrong shape', JSON.stringify({ foo: 'bar' })],
        ['legacy cookie without userId and secret', JSON.stringify({
            lastUsed: { deviceId: mockAccounts[0].deviceId, organisationId: mockAccounts[0].organisationId, lastUsedAt: mockAccounts[0].lastUsedAt },
            otherAccounts: [],
        })],
        ['invalid secret', JSON.stringify({ lastUsed: { ...mockAccounts[0], deviceSecret: 'short' }, otherAccounts: [] })],
    ])('should treat a malformed cookie (%s) as no device', (_, value) => {
        mockCookieList.get.mockReturnValueOnce({ value });
        const { account, accountCookie } = getDeviceAccountFromCookies({
            cookieList: mockCookieList as any,
            organisationId: mockAccounts[0].organisationId,
            userId: userIds[0],
        });
        expect(accountCookie).toBeNull();
        expect(account).toBeNull();
    });
});

describe('setDeviceAccountCookie', () => {
    const secret = 'b'.repeat(43);
    const orgId = '7f81af2e-a2e7-49f4-8fd9-fabb02666e89';
    const makeAccount = (i: number, overwrite?: Partial<DeviceIdsCookieAccount>): DeviceIdsCookieAccount => ({
        deviceId: `a5deab1d-66ea-441a-afe0-${String(i).padStart(12, '0')}`,
        deviceSecret: secret,
        organisationId: orgId,
        userId: `c0e1f6a4-3b39-4f35-9a1f-${String(i).padStart(12, '0')}`,
        lastUsedAt: dayjs('2024-01-01').add(i, 'day').toISOString(),
        ...overwrite,
    });
    const getWrittenCookie = (set: ReturnType<typeof vi.fn>): DeviceIdsCookie => JSON.parse(set.mock.calls[0][1]);

    it('creates a new cookie with the account as lastUsed', () => {
        const set = vi.fn();
        setDeviceAccountCookie({ cookieList: { set } as any, accountCookie: null, account: makeAccount(1) });

        expect(set).toHaveBeenCalledWith('device-ids', expect.any(String), { httpOnly: true, secure: true, path: '/', sameSite: 'strict' });
        expect(getWrittenCookie(set)).toEqual({ lastUsed: makeAccount(1), otherAccounts: [] });
    });

    it('keeps one entry per (organisation, user) and keeps accounts of other users', () => {
        const set = vi.fn();
        const oldEntryOfUser = makeAccount(1, { deviceId: '0a310e23-1d1e-44d8-8bfa-cba1d35ef266' });
        setDeviceAccountCookie({
            cookieList: { set } as any,
            accountCookie: { lastUsed: makeAccount(2), otherAccounts: [oldEntryOfUser] },
            account: makeAccount(1),
        });

        const written = getWrittenCookie(set);
        expect(written.lastUsed).toEqual(makeAccount(1));
        expect(written.otherAccounts).toEqual([makeAccount(2)]);
    });

    it('asLastUsed: false keeps the lastUsed entry of another user and adds the account to otherAccounts', () => {
        const set = vi.fn();
        const account = makeAccount(1, { lastUsedAt: dayjs('2024-02-01').toISOString() });
        setDeviceAccountCookie({
            cookieList: { set } as any,
            accountCookie: { lastUsed: makeAccount(2), otherAccounts: [makeAccount(3)] },
            account,
            asLastUsed: false,
        });

        const written = getWrittenCookie(set);
        expect(written.lastUsed).toEqual(makeAccount(2));
        expect(written.otherAccounts).toEqual([account, makeAccount(3)]);
    });

    it.each([
        ['there is no cookie yet', null],
        ['lastUsed is an old entry of the same user', { lastUsed: makeAccount(1, { deviceId: '0a310e23-1d1e-44d8-8bfa-cba1d35ef266' }), otherAccounts: [makeAccount(2)] }],
    ])('asLastUsed: false still uses the account as lastUsed if %s', (_, accountCookie) => {
        const set = vi.fn();
        setDeviceAccountCookie({ cookieList: { set } as any, accountCookie, account: makeAccount(1), asLastUsed: false });

        const written = getWrittenCookie(set);
        expect(written.lastUsed).toEqual(makeAccount(1));
        expect(written.otherAccounts).toEqual(accountCookie ? [makeAccount(2)] : []);
    });

    it('drops the least recently used entries above the limit', () => {
        const set = vi.fn();
        const others = Array.from({ length: 12 }, (_, i) => makeAccount(i + 10));
        setDeviceAccountCookie({
            cookieList: { set } as any,
            accountCookie: { lastUsed: others[0], otherAccounts: others.slice(1) },
            account: makeAccount(1),
        });

        const written = getWrittenCookie(set);
        expect(written.otherAccounts).toHaveLength(9);
        // the most recent ones are kept
        expect(written.otherAccounts[0]).toEqual(others[11]);
        expect(written.otherAccounts.map(a => a.deviceId)).not.toContain(others[0].deviceId);
    });
});

describe('userAgentFamilyChanged', () => {
    const stored = JSON.stringify(getMockUserAgent());

    it('returns false for the same browser and OS', () => {
        expect(userAgentFamilyChanged(stored, getMockUserAgent())).toBe(false);
    });
    it('ignores browser and OS version updates', () => {
        expect(userAgentFamilyChanged(stored, getMockUserAgent({
            browser: { name: 'Chrome', version: '121', major: '121' },
            os: { name: 'Windows', version: '11' },
        }))).toBe(false);
    });
    it('ignores device type, model, vendor, engine and CPU', () => {
        expect(userAgentFamilyChanged(stored, getMockUserAgent({
            device: { type: 'mobile', vendor: 'Samsung', model: 'K' },
            engine: { name: 'Other', version: '1' },
            cpu: { architecture: 'arm64' },
            ua: 'something else',
        }))).toBe(false);
    });
    it('returns true when the browser name changes', () => {
        expect(userAgentFamilyChanged(stored, getMockUserAgent({ browser: { name: 'Firefox', version: '120', major: '120' } }))).toBe(true);
    });
    it('returns true when the OS name changes', () => {
        expect(userAgentFamilyChanged(stored, getMockUserAgent({ os: { name: 'Linux', version: '6' } }))).toBe(true);
    });
    it('returns true when the stored user agent cannot be parsed', () => {
        expect(userAgentFamilyChanged('not json', getMockUserAgent())).toBe(true);
    });
    it('returns true when no user agent is stored', () => {
        expect(userAgentFamilyChanged(null, getMockUserAgent())).toBe(true);
        expect(userAgentFamilyChanged(undefined, getMockUserAgent())).toBe(true);
        expect(userAgentFamilyChanged('null', getMockUserAgent())).toBe(true);
    });
    it('returns true when the browser or OS name is missing on either side', () => {
        const noBrowser = getMockUserAgent({ browser: { name: undefined } });
        const noOS = getMockUserAgent({ os: { name: undefined } });
        expect(userAgentFamilyChanged(stored, noBrowser)).toBe(true);
        expect(userAgentFamilyChanged(stored, noOS)).toBe(true);
        expect(userAgentFamilyChanged(JSON.stringify(noBrowser), getMockUserAgent())).toBe(true);
        expect(userAgentFamilyChanged(JSON.stringify(noOS), getMockUserAgent())).toBe(true);
    });
    it('returns true when both sides have no browser and OS name (unknown clients never match)', () => {
        const unknown = getMockUserAgent({ browser: { name: undefined }, os: { name: undefined } });
        expect(userAgentFamilyChanged(JSON.stringify(unknown), unknown)).toBe(true);
    });
});

describe('getIPAddress', () => {
    it('should return true-client-ip header when present', () => {
        const mockHeaders = {
            get: vi.fn((header: string) => {
                if (header === 'true-client-ip') return '203.0.113.1';
                if (header === 'x-forwarded-for') return '198.51.100.1';
                return null;
            })
        } as any;

        const result = getIPAddress(mockHeaders);
        expect(result).toBe('203.0.113.1');
        expect(mockHeaders.get).toHaveBeenCalledWith('true-client-ip');
    });

    it('should fall back to x-forwarded-for when true-client-ip is not present', () => {
        const mockHeaders = {
            get: vi.fn((header: string) => {
                if (header === 'x-forwarded-for') return '198.51.100.1';
                return null;
            })
        } as any;

        const result = getIPAddress(mockHeaders);
        expect(result).toBe('198.51.100.1');
        expect(mockHeaders.get).toHaveBeenCalledWith('true-client-ip');
        expect(mockHeaders.get).toHaveBeenCalledWith('x-forwarded-for');
    });

    it('should return "Unknown IP" when neither header is present', () => {
        const mockHeaders = {
            get: vi.fn(() => null)
        } as any;

        const result = getIPAddress(mockHeaders);
        expect(result).toBe('Unknown IP');
        expect(mockHeaders.get).toHaveBeenCalledWith('true-client-ip');
        expect(mockHeaders.get).toHaveBeenCalledWith('x-forwarded-for');
    });
});

describe('session lifetime', () => {
    const now = new Date('2024-01-01T12:00:00.000Z');

    describe('getSessionIdleDays', () => {
        it('is 7 days for a password-only login', () => {
            expect(getSessionIdleDays(false)).toBe(7);
        });
        it('is 30 days for a login with MFA', () => {
            expect(getSessionIdleDays(true)).toBe(30);
        });
    });

    describe('calculateSessionAbsoluteEOL', () => {
        it('is 30 days after login for password only', () => {
            expect(calculateSessionAbsoluteEOL({ mfaUsed: false, role: AuthRole.user, now }))
                .toEqual(dayjs(now).add(30, 'days').toDate());
        });
        it('is 90 days after login for password + MFA', () => {
            expect(calculateSessionAbsoluteEOL({ mfaUsed: true, role: AuthRole.materialManager, now }))
                .toEqual(dayjs(now).add(90, 'days').toDate());
        });
        it('is capped at 30 days for admins, even with MFA', () => {
            expect(calculateSessionAbsoluteEOL({ mfaUsed: true, role: AuthRole.admin, now }))
                .toEqual(dayjs(now).add(30, 'days').toDate());
        });
        it('is 30 days for admins without MFA', () => {
            expect(calculateSessionAbsoluteEOL({ mfaUsed: false, role: AuthRole.admin, now }))
                .toEqual(dayjs(now).add(30, 'days').toDate());
        });
    });

    describe('calculateRefreshTokenEOL', () => {
        it('is now + idle timeout while the absolute end of life is further away (password)', () => {
            const absoluteEOL = dayjs(now).add(20, 'days').toDate();
            expect(calculateRefreshTokenEOL({ mfaUsed: false, absoluteEOL }, now))
                .toEqual(dayjs(now).add(7, 'days').toDate());
        });
        it('is now + idle timeout while the absolute end of life is further away (MFA)', () => {
            const absoluteEOL = dayjs(now).add(60, 'days').toDate();
            expect(calculateRefreshTokenEOL({ mfaUsed: true, absoluteEOL }, now))
                .toEqual(dayjs(now).add(30, 'days').toDate());
        });
        it('never outlives the absolute end of life', () => {
            const absoluteEOL = dayjs(now).add(2, 'days').toDate();
            expect(calculateRefreshTokenEOL({ mfaUsed: true, absoluteEOL }, now)).toEqual(absoluteEOL);
        });
        it('does not extend a session past its absolute end of life on later refreshes', () => {
            const login = now;
            const absoluteEOL = calculateSessionAbsoluteEOL({ mfaUsed: false, role: AuthRole.user, now: login });
            const day29 = dayjs(login).add(29, 'days').toDate();
            expect(calculateRefreshTokenEOL({ mfaUsed: false, absoluteEOL }, day29)).toEqual(absoluteEOL);
        });
    });
});
