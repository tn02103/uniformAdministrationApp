import dayjs from "@/lib/dayjs";
import type { DeviceIdsCookie, DeviceIdsCookieAccount } from "./device";
import * as Devices from "./device";

vi.mock('../shared/config', () => ({
    AuthConfig: {
        deviceCookie: 'device-ids',
        maxDeviceCookieAccounts: 10,
    },
}));

describe('Devices.getAccountFromCookies', () => {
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
        const { account, accountCookie } = Devices.getAccountFromCookies({
            cookieList: mockCookieList as any,
            organisationId: mockAccounts[0].organisationId,
            userId: userIds[0],
        });
        expect(accountCookie).toMatchObject(getMockValue());
        expect(account).toMatchObject(mockAccounts[0]);
    });

    it('should return the device account of the user if not last used', () => {
        const { account, accountCookie } = Devices.getAccountFromCookies({
            cookieList: mockCookieList as any,
            organisationId: mockAccounts[2].organisationId,
            userId: userIds[1],
        });
        expect(accountCookie).toMatchObject(getMockValue());
        expect(account).toMatchObject(mockAccounts[2]);
    });

    it('should not return the account of another user of the same organisation', () => {
        const { account } = Devices.getAccountFromCookies({
            cookieList: mockCookieList as any,
            organisationId: mockAccounts[1].organisationId,
            userId: userIds[1],
        });
        expect(account).toBeNull();
    });

    it('should return null if no matching device account is found', () => {
        const { account, accountCookie } = Devices.getAccountFromCookies({
            cookieList: mockCookieList as any,
            organisationId: "e9571df7-d644-442e-aaa4-6e856a1ede73",
            userId: userIds[0],
        });
        expect(accountCookie).toMatchObject(getMockValue());
        expect(account).toBeNull();
    });

    it('should return null if cookieList is empty', () => {
        mockCookieList.get.mockReturnValueOnce(null);
        const { account, accountCookie } = Devices.getAccountFromCookies({
            cookieList: mockCookieList as any,
            organisationId: mockAccounts[0].organisationId,
            userId: userIds[0],
        });
        expect(accountCookie).toBeNull();
        expect(account).toBeNull();
    });

    it('should return no account if organisationId or userId is missing', () => {
        const withoutBoth = Devices.getAccountFromCookies({ cookieList: mockCookieList as any });
        const withoutUser = Devices.getAccountFromCookies({ cookieList: mockCookieList as any, organisationId: mockAccounts[0].organisationId });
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
        const { account, accountCookie } = Devices.getAccountFromCookies({
            cookieList: mockCookieList as any,
            organisationId: mockAccounts[0].organisationId,
            userId: userIds[0],
        });
        expect(accountCookie).toBeNull();
        expect(account).toBeNull();
    });
});

describe('Devices.setAccountCookie', () => {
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
        Devices.setAccountCookie({ cookieList: { set } as any, accountCookie: null, account: makeAccount(1) });

        expect(set).toHaveBeenCalledWith('device-ids', expect.any(String), { httpOnly: true, secure: true, path: '/', sameSite: 'strict' });
        expect(getWrittenCookie(set)).toEqual({ lastUsed: makeAccount(1), otherAccounts: [] });
    });

    it('keeps one entry per (organisation, user) and keeps accounts of other users', () => {
        const set = vi.fn();
        const oldEntryOfUser = makeAccount(1, { deviceId: '0a310e23-1d1e-44d8-8bfa-cba1d35ef266' });
        Devices.setAccountCookie({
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
        Devices.setAccountCookie({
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
        Devices.setAccountCookie({ cookieList: { set } as any, accountCookie, account: makeAccount(1), asLastUsed: false });

        const written = getWrittenCookie(set);
        expect(written.lastUsed).toEqual(makeAccount(1));
        expect(written.otherAccounts).toEqual(accountCookie ? [makeAccount(2)] : []);
    });

    it('drops the least recently used entries above the limit', () => {
        const set = vi.fn();
        const others = Array.from({ length: 12 }, (_, i) => makeAccount(i + 10));
        Devices.setAccountCookie({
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
