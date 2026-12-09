import dayjs from "@/lib/dayjs";
 
import { AuthRole } from "@/lib/AuthRoles";
import { MFAType } from "@/prisma/client";
import { calculateSessionLifetime, DeviceIdsCookie, DeviceIdsCookieAccount, deviceSecretMatches, generateDeviceSecret, getIPAddress, hashDeviceSecret, RiskLevel, setDeviceAccountCookie, UserAgent, getDeviceAccountFromCookies, validateDeviceFingerprint, getUserMFAConfig, verifyMFAToken } from "./helper";
import { verifyEmailCode } from "./email/verifyCode";
import { getMockUserAgent } from './__testHelpers__/mockData';
import { __unsecuredVerifyTwoFactorCode } from "./mfa/verify";
import { prisma } from "@/lib/db";

// Mock dependencies
vi.mock('@/lib/db', () => ({
    prisma: {
        user: {
            findUnique: vi.fn(),
        },
    },
}));

vi.mock('./email/verifyCode', () => ({
    verifyEmailCode: vi.fn(),
}));

vi.mock('./mfa/verify', () => ({
    __unsecuredVerifyTwoFactorCode: vi.fn(),
}));

vi.mock('./config', () => ({
    AuthConfig: {
        sessionAgesInDays: {
            no2FA: 7,
            email2FA: 14,
            totp2FA: 30,
            newDevice: 3,
            requirePasswordReauth: 90,
        },
        deviceCookie: 'device-ids',
        maxDeviceCookieAccounts: 10,
    },
}));

const mockPrisma = vi.mocked(prisma);
const mockVerifyEmailCode = vi.mocked(verifyEmailCode);
const mockUnsecuredVerifyTwoFactorCode = vi.mocked(__unsecuredVerifyTwoFactorCode);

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

describe('device secret', () => {
    it('generates a random 43 char base64url secret', () => {
        const a = generateDeviceSecret();
        const b = generateDeviceSecret();
        expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(a).not.toEqual(b);
    });

    it('stores only the sha256 hex hash', () => {
        const secret = generateDeviceSecret();
        const hash = hashDeviceSecret(secret);
        expect(hash).toMatch(/^[0-9a-f]{64}$/);
        expect(hash).not.toContain(secret);
    });

    it('matches only the correct secret', () => {
        const secret = generateDeviceSecret();
        const hash = hashDeviceSecret(secret);
        expect(deviceSecretMatches(secret, hash)).toBe(true);
        expect(deviceSecretMatches(generateDeviceSecret(), hash)).toBe(false);
        expect(deviceSecretMatches(secret, 'too-short')).toBe(false);
    });
});

describe('validateDeviceFingerprint', () => {
    const mockCurrent = {
        deviceId: 'device-123',
        ipAddress: '192.168.1.100',
        userAgent: getMockUserAgent()
    }
    const mockExpected = {
        deviceId: 'device-123',
        ipAddress: '192.168.1.100',
        userAgent: JSON.stringify(getMockUserAgent()),
    }

    describe('SEVERE risk scenarios', () => {
        it('should return SEVERE risk when device ID mismatch occurs', async () => {
            const result = await validateDeviceFingerprint({
                current: mockCurrent,
                expected: {
                    ...mockExpected,
                    deviceId: 'different-device-id',
                },
            });

            expect(result.riskLevel).toBe(RiskLevel.SEVERE);
            expect(result.reasons).toEqual(['Device ID mismatch']);
        });
        it('should return SEVERE risk when stored user agent is invalid JSON', async () => {
            const result = await validateDeviceFingerprint({
                current: mockCurrent,
                expected: {
                    ...mockExpected,
                    userAgent: 'invalid-json-{malformed'
                },

            });

            expect(result.riskLevel).toBe(RiskLevel.SEVERE);
            expect(result.reasons).toContain('Invalid stored user agent');
        });

        it('should return SEVERE risk when OS name changes', async () => {
            const currentUAWithDifferentOS = getMockUserAgent({
                os: { name: 'macOS', version: '13' } // Changed from Windows to macOS
            });

            const result = await validateDeviceFingerprint({
                current: {
                    ...mockCurrent,
                    userAgent: currentUAWithDifferentOS
                },
                expected: mockExpected,
            });

            expect(result.riskLevel).toBe(RiskLevel.SEVERE);
            expect(result.reasons).toEqual(['OS name changed']);
        });

        it('should return SEVERE risk when device type changes', async () => {
            const currentUAWithDifferentDeviceType = getMockUserAgent({
                device: { vendor: undefined, model: undefined, type: 'mobile' } // Changed from desktop to mobile
            });

            const result = await validateDeviceFingerprint({
                current: {
                    ...mockCurrent,
                    userAgent: currentUAWithDifferentDeviceType
                },
                expected: mockExpected,
            });

            expect(result.riskLevel).toBe(RiskLevel.SEVERE);
            expect(result.reasons).toEqual(['Device type changed']);
        });

        it('should return SEVERE risk when browser name changes', async () => {
            const currentUAWithDifferentBrowser = getMockUserAgent({
                browser: { name: 'Firefox', version: '120.0.0.0', major: '120' } // Changed from Chrome to Firefox
            });

            const result = await validateDeviceFingerprint({
                current: {
                    ...mockCurrent,
                    userAgent: currentUAWithDifferentBrowser
                },
                expected: mockExpected,
            });

            expect(result.riskLevel).toBe(RiskLevel.SEVERE);
            expect(result.reasons).toEqual(['Browser name changed']);
        });

        it('should return SEVERE risk when multiple critical properties change', async () => {
            const currentUAWithMultipleChanges = getMockUserAgent({
                os: { name: 'Linux', version: '22.04' }, // Changed OS
                device: { vendor: undefined, model: undefined, type: 'mobile' }, // Changed device type
                browser: { name: 'Safari', version: '16.0', major: '16' } // Changed browser
            });

            const result = await validateDeviceFingerprint({
                current: {
                    ...mockCurrent,
                    userAgent: currentUAWithMultipleChanges
                },
                expected: mockExpected,
            });

            expect(result.riskLevel).toBe(RiskLevel.SEVERE);
            expect(result.reasons).toEqual(['OS name changed', 'Device type changed', 'Browser name changed']);
        });
    });

    describe('HIGH risk scenarios', () => {
        it('should return HIGH risk when OS version changes', async () => {
            const currentUAWithDifferentOSVersion = getMockUserAgent({
                os: { name: 'Windows', version: '11' } // Changed from version 10 to 11
            });

            const result = await validateDeviceFingerprint({
                current: {
                    ...mockCurrent,
                    userAgent: currentUAWithDifferentOSVersion
                },
                expected: mockExpected,
            });

            expect(result.riskLevel).toBe(RiskLevel.HIGH);
            expect(result.reasons).toEqual(['OS version updated']);
        });

        it('should return HIGH risk when OS version changes with IP address change', async () => {
            const currentUAWithDifferentOSVersion = getMockUserAgent({
                os: { name: 'Windows', version: '11' }
            });

            const result = await validateDeviceFingerprint({
                current: {
                    ...mockCurrent,
                    ipAddress: '192.168.1.200', // Different IP
                    userAgent: currentUAWithDifferentOSVersion
                },
                expected: mockExpected,
            });

            expect(result.riskLevel).toBe(RiskLevel.HIGH);
            expect(result.reasons).toEqual(['IP address changed', 'OS version updated']);
        });
    });

    describe('MEDIUM risk scenarios', () => {
        it('should return MEDIUM risk when browser version changes', async () => {
            const currentUAWithDifferentBrowserVersion = getMockUserAgent({
                browser: { name: 'Chrome', version: '121.0.0.0', major: '121' } // Updated browser version
            });

            const result = await validateDeviceFingerprint({
                current: {
                    ...mockCurrent,
                    userAgent: currentUAWithDifferentBrowserVersion
                },
                expected: mockExpected,
            });

            expect(result.riskLevel).toBe(RiskLevel.MEDIUM);
            expect(result.reasons).toEqual(['Browser version updated']);
        });

        it('should return MEDIUM risk when browser version changes with IP address change', async () => {
            const currentUAWithDifferentBrowserVersion = getMockUserAgent({
                browser: { name: 'Chrome', version: '121.0.0.0', major: '121' }
            });

            const result = await validateDeviceFingerprint({
                current: {
                    ...mockCurrent,
                    ipAddress: '10.0.0.50', // Different IP
                    userAgent: currentUAWithDifferentBrowserVersion
                },
                expected: mockExpected,
            });

            expect(result.riskLevel).toBe(RiskLevel.MEDIUM);
            expect(result.reasons).toEqual(['IP address changed', 'Browser version updated']);
        });
    });

    describe('LOW risk scenarios', () => {
        it('should return LOW risk when everything matches perfectly', async () => {
            const result = await validateDeviceFingerprint({
                current: mockCurrent,
                expected: mockExpected,
            });

            expect(result.riskLevel).toBe(RiskLevel.LOW);
            expect(result.reasons).toEqual([]);
        });

        it('should return LOW risk when only IP address changes', async () => {
            const result = await validateDeviceFingerprint({
                current: {
                    ...mockCurrent,
                    ipAddress: '203.0.113.50', // Different IP (mobile user scenario)
                },
                expected: mockExpected,
            });

            expect(result.riskLevel).toBe(RiskLevel.LOW);
            expect(result.reasons).toEqual(['IP address changed']);
        });
    });

    describe('edge cases and malformed data', () => {
        it('should handle stored user agent with missing properties gracefully', async () => {
            const result = await validateDeviceFingerprint({
                current: mockCurrent,
                expected: {
                    ...mockExpected,
                    userAgent: JSON.stringify({
                        os: { name: 'Windows' }, // Missing version
                        // Missing device property entirely
                        browser: { name: 'Chrome' } // Missing version
                    })
                },
            });

            expect(result.riskLevel).toBe(RiskLevel.SEVERE);
            expect(result.reasons).toEqual(["OS version updated", "Device type changed", "Browser version updated"]);
        });

        it('should handle current user agent with missing properties gracefully', async () => {
            const incompleteCurrentUA = getMockUserAgent({
                os: { name: 'Windows', version: null as unknown as string }, // Missing version
                device: { vendor: undefined, model: undefined, type: undefined }, // Missing type
                browser: { name: 'Chrome', version: undefined, major: undefined } // Missing version
            });

            const result = await validateDeviceFingerprint({
                current: {
                    ...mockCurrent,
                    userAgent: incompleteCurrentUA
                },
                expected: mockExpected,
            });

            expect(result.riskLevel).toBe(RiskLevel.SEVERE);
            expect(result.reasons).toEqual(['OS version updated', 'Device type changed', 'Browser version updated']);
        });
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

describe('calculateSessionLifetime', () => {
    const baseDate = new Date('2024-01-01T12:00:00.000Z');

    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(baseDate);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    describe('MFA-based base lifetime', () => {
        it('should use no2FA config (7 days) when no MFA is configured', () => {
            const result = calculateSessionLifetime({
                isNewDevice: false,
                fingerprintRisk: RiskLevel.LOW,
                lastPWValidation: baseDate,
                userRole: AuthRole.user,
            });

            expect(result).not.toBeNull();
            const expectedDate = new Date('2024-01-08T12:00:00.000Z'); // 7 days
            expect(result?.getTime()).toBe(expectedDate.getTime());
        });

        it('should use email2FA config (14 days) when email MFA is configured', () => {
            const result = calculateSessionLifetime({
                isNewDevice: false,
                fingerprintRisk: RiskLevel.LOW,
                mfa: {
                    lastValidation: baseDate,
                    type: MFAType.email,
                },
                lastPWValidation: baseDate,
                userRole: AuthRole.user,
            });

            expect(result).not.toBeNull();
            const expectedDate = new Date('2024-01-15T12:00:00.000Z'); // 14 days
            expect(result?.getTime()).toBe(expectedDate.getTime());
        });

        it('should use totp2FA config (30 days) when TOTP MFA is configured', () => {
            const result = calculateSessionLifetime({
                isNewDevice: false,
                fingerprintRisk: RiskLevel.LOW,
                mfa: {
                    lastValidation: baseDate,
                    type: MFAType.totp,
                },
                lastPWValidation: baseDate,
                userRole: AuthRole.user,
            });

            expect(result).not.toBeNull();
            const expectedDate = new Date('2024-01-31T12:00:00.000Z'); // 30 days
            expect(result?.getTime()).toBe(expectedDate.getTime());
        });
    });

    describe('New device penalty', () => {
        it('should limit to newDevice config (3 days) for new devices', () => {
            const result = calculateSessionLifetime({
                isNewDevice: true,
                fingerprintRisk: RiskLevel.LOW,
                mfa: {
                    lastValidation: baseDate,
                    type: MFAType.totp, // Would be 30 days normally
                },
                lastPWValidation: baseDate,
                userRole: AuthRole.user,
            });

            expect(result).not.toBeNull();
            const expectedDate = new Date('2024-01-04T12:00:00.000Z'); // Limited to 3 days
            expect(result?.getTime()).toBe(expectedDate.getTime());
        });

        it('should not affect sessions shorter than newDevice limit', () => {
            const result = calculateSessionLifetime({
                isNewDevice: true,
                fingerprintRisk: RiskLevel.LOW,
                // no MFA = 7 days, but new device limit is 3 days
                lastPWValidation: baseDate,
                userRole: AuthRole.user,
            });

            expect(result).not.toBeNull();
            const expectedDate = new Date('2024-01-04T12:00:00.000Z'); // 3 days
            expect(result?.getTime()).toBe(expectedDate.getTime());
        });
    });

    describe('Risk-based reduction', () => {
        it('should not reduce session lifetime for LOW risk (1.0x)', () => {
            const result = calculateSessionLifetime({
                isNewDevice: false,
                fingerprintRisk: RiskLevel.LOW,
                lastPWValidation: baseDate,
                userRole: AuthRole.user,
            });

            expect(result).not.toBeNull();
            const expectedDate = new Date('2024-01-08T12:00:00.000Z'); // 7 days
            expect(result?.getTime()).toBe(expectedDate.getTime());
        });

        it('should reduce session lifetime for MEDIUM risk (0.7x)', () => {
            const result = calculateSessionLifetime({
                isNewDevice: false,
                fingerprintRisk: RiskLevel.MEDIUM,
                lastPWValidation: baseDate,
                userRole: AuthRole.user,
            });

            expect(result).not.toBeNull();
            const expectedDate = new Date('2024-01-06T09:36:00.000Z'); // 7 * 0.7 = 4.9 days
            expect(result?.getTime()).toBe(expectedDate.getTime());
        });

        it('should reduce session lifetime for HIGH risk (0.3x)', () => {
            const result = calculateSessionLifetime({
                isNewDevice: false,
                fingerprintRisk: RiskLevel.HIGH,
                lastPWValidation: baseDate,
                userRole: AuthRole.user,
            });

            expect(result).not.toBeNull();
            const expectedDate = new Date('2024-01-03T14:24:00.000Z'); // 7 * 0.3 = 2.1 days
            expect(result?.getTime()).toBe(expectedDate.getTime());
        });

        it('should force re-auth for SEVERE risk (0x)', () => {
            const result = calculateSessionLifetime({
                isNewDevice: false,
                fingerprintRisk: RiskLevel.SEVERE,
                lastPWValidation: baseDate,
                userRole: AuthRole.user,
            });

            expect(result).toBeNull();
        });
    });

    describe('Admin role reduction', () => {
        it('should reduce session lifetime for admin users (0.7x)', () => {
            const result = calculateSessionLifetime({
                isNewDevice: false,
                fingerprintRisk: RiskLevel.LOW,
                lastPWValidation: baseDate,
                userRole: AuthRole.admin,
            });

            expect(result).not.toBeNull();
            const expectedDate = new Date('2024-01-06T09:36:00.000Z'); // 7 * 0.7 = 4.9 days
            expect(result?.getTime()).toBe(expectedDate.getTime());
        });

        it('should not reduce session lifetime for non-admin users', () => {
            const result = calculateSessionLifetime({
                isNewDevice: false,
                fingerprintRisk: RiskLevel.LOW,
                lastPWValidation: baseDate,
                userRole: AuthRole.inspector,
            });

            expect(result).not.toBeNull();
            const expectedDate = new Date('2024-01-08T12:00:00.000Z'); // 7 days
            expect(result?.getTime()).toBe(expectedDate.getTime());
        });
    });

    describe('Password age check', () => {
        it('should force re-auth when password is older than requirePasswordReauth (90 days)', () => {
            const oldPasswordDate = new Date('2023-09-01T12:00:00.000Z'); // More than 90 days ago

            const result = calculateSessionLifetime({
                isNewDevice: false,
                fingerprintRisk: RiskLevel.LOW,
                lastPWValidation: oldPasswordDate,
                userRole: AuthRole.user,
            });

            expect(result).toBeNull();
        });

        it('should allow session when password is within 90 days', () => {
            const recentPasswordDate = new Date('2023-12-15T12:00:00.000Z'); // Less than 90 days ago

            const result = calculateSessionLifetime({
                isNewDevice: false,
                fingerprintRisk: RiskLevel.LOW,
                lastPWValidation: recentPasswordDate,
                userRole: AuthRole.user,
            });

            expect(result).not.toBeNull();
        });
    });

    describe('Combined scenarios', () => {
        it('should apply multiple reductions correctly (new device + MEDIUM risk + admin)', () => {
            const result = calculateSessionLifetime({
                isNewDevice: true, // Limited to 3 days
                fingerprintRisk: RiskLevel.MEDIUM, // 0.7x
                mfa: {
                    lastValidation: baseDate,
                    type: MFAType.totp, // Would be 30 days
                },
                lastPWValidation: baseDate,
                userRole: AuthRole.admin, // 0.7x
            });

            expect(result).not.toBeNull();
            // 30 days -> limited to 3 days by newDevice -> 3 * 0.7 * 0.7 = 1.47 days
            const expectedDate = new Date('2024-01-02T23:16:48.000Z');
            expect(result?.getTime()).toBe(expectedDate.getTime());
        });

        it('should return null when combined reductions result in zero', () => {
            const result = calculateSessionLifetime({
                isNewDevice: false,
                fingerprintRisk: RiskLevel.SEVERE, // 0x multiplier
                mfa: {
                    lastValidation: baseDate,
                    type: MFAType.totp,
                },
                lastPWValidation: baseDate,
                userRole: AuthRole.admin,
            });

            expect(result).toBeNull();
        });
    });
});

describe('getUserMFAConfig', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });
    const userFindUniqueMock = vi.mocked(prisma.user.findUnique);

    it('should throw error when user is not found', async () => {
        userFindUniqueMock.mockResolvedValue(null);

        await expect(getUserMFAConfig('user-123')).rejects.toThrow('User not found');
    });

    it('should return enabled: true with user method when user.twoFAEnabled is true', async () => {
        userFindUniqueMock.mockResolvedValue({
            id: 'user-123',
            twoFAEnabled: true,
            default2FAMethod: MFAType.totp,
            role: AuthRole.user,
            organisation: {
                organisationConfiguration: null,
            },
        } as any);

        const result = await getUserMFAConfig('user-123');

        expect(result).toEqual({
            enabled: true,
            method: MFAType.totp,
        });
    });

    it('should default to "email" method when user.default2FAMethod is null', async () => {
        userFindUniqueMock.mockResolvedValue({
            id: 'user-123',
            twoFAEnabled: true,
            default2FAMethod: null,
            role: AuthRole.user,
            organisation: {
                organisationConfiguration: null,
            },
        } as any);

        const result = await getUserMFAConfig('user-123');

        expect(result).toEqual({
            enabled: true,
            method: 'email',
        });
    });

    it('should return enabled: true when org config requires 2FA for all users', async () => {
        userFindUniqueMock.mockResolvedValue({
            id: 'user-123',
            twoFAEnabled: false,
            default2FAMethod: MFAType.email,
            role: AuthRole.user,
            organisation: {
                organisationConfiguration: {
                    twoFactorAuthRule: 'required',
                },
            },
        } as any);

        const result = await getUserMFAConfig('user-123');

        expect(result).toEqual({
            enabled: true,
            method: MFAType.email,
        });
    });

    it('should return enabled: true when org requires 2FA for administrators and user is admin', async () => {
        vi.mocked(mockPrisma.user.findUnique).mockResolvedValue({
            id: 'user-123',
            twoFAEnabled: false,
            default2FAMethod: MFAType.totp,
            role: AuthRole.admin,
            organisation: {
                organisationConfiguration: {
                    twoFactorAuthRule: 'administrators',
                },
            },
        } as any);

        const result = await getUserMFAConfig('user-123');

        expect(result).toEqual({
            enabled: true,
            method: MFAType.totp,
        });
    });

    it('should return enabled: false when org requires 2FA for administrators but user is not admin', async () => {
        userFindUniqueMock.mockResolvedValue({
            id: 'user-123',
            twoFAEnabled: false,
            default2FAMethod: MFAType.email,
            role: AuthRole.inspector,
            organisation: {
                organisationConfiguration: {
                    twoFactorAuthRule: 'administrators',
                },
            },
        } as any);

        const result = await getUserMFAConfig('user-123');

        expect(result).toEqual({
            enabled: false,
            methdo: null, // Note: typo in original code "methdo"
        });
    });

    it('should return enabled: false when no 2FA requirements are met', async () => {
        userFindUniqueMock.mockResolvedValue({
            id: 'user-123',
            twoFAEnabled: false,
            default2FAMethod: MFAType.email,
            role: AuthRole.user,
            organisation: {
                organisationConfiguration: {
                    twoFactorAuthRule: 'optional',
                },
            },
        } as any);

        const result = await getUserMFAConfig('user-123');

        expect(result).toEqual({
            enabled: false,
            methdo: null, // Note: typo in original code "methdo"
        });
    });

    it('should return enabled: false when organisationConfiguration is null', async () => {
        userFindUniqueMock.mockResolvedValue({
            id: 'user-123',
            twoFAEnabled: false,
            default2FAMethod: MFAType.email,
            role: AuthRole.user,
            organisation: {
                organisationConfiguration: null,
            },
        } as any);

        const result = await getUserMFAConfig('user-123');

        expect(result).toEqual({
            enabled: false,
            methdo: null, // Note: typo in original code "methdo"
        });
    });

    it('should prioritize user.twoFAEnabled over org config', async () => {
        userFindUniqueMock.mockResolvedValue({
            id: 'user-123',
            twoFAEnabled: true,
            default2FAMethod: MFAType.totp,
            role: AuthRole.user,
            organisation: {
                organisationConfiguration: {
                    twoFactorAuthRule: 'optional', // Would normally disable
                },
            },
        } as any);

        const result = await getUserMFAConfig('user-123');

        expect(result).toEqual({
            enabled: true,
            method: MFAType.totp,
        });
    });
});

describe('verifyMFAToken', () => {
    const mockLogData = {
        ipAddress: '192.168.1.1',
        userAgent: {} as UserAgent,
    };

    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('should call verifyEmailCode with the validated deviceId when appId is "email"', async () => {
        mockVerifyEmailCode.mockResolvedValue(undefined);

        await verifyMFAToken(
            '123456',
            'user-123',
            'email',
            'org-456',
            { ...mockLogData, deviceId: 'device-123' }
        );

        expect(mockVerifyEmailCode).toHaveBeenCalledWith('org-456', 'user-123', '123456', 'device-123');
        expect(mockUnsecuredVerifyTwoFactorCode).not.toHaveBeenCalled();
    });

    it('should call __unsecuredVerifyTwoFactorCode for TOTP appId', async () => {
        mockUnsecuredVerifyTwoFactorCode.mockResolvedValue(undefined);

        await verifyMFAToken(
            '123456',
            'user-123',
            'app-789',
            'org-456',
            mockLogData
        );

        expect(mockUnsecuredVerifyTwoFactorCode).toHaveBeenCalledWith(
            'org-456',
            'user-123',
            '123456',
            'app-789',
            mockLogData
        );
        expect(mockVerifyEmailCode).not.toHaveBeenCalled();
    });

    it('should propagate errors from verifyEmailCode', async () => {
        const error = new Error('Invalid email code');
        mockVerifyEmailCode.mockRejectedValue(error);

        await expect(
            verifyMFAToken('123456', 'user-123', 'email', 'org-456', mockLogData)
        ).rejects.toThrow('Invalid email code');
    });

    it('should propagate errors from __unsecuredVerifyTwoFactorCode', async () => {
        const error = new Error('Invalid TOTP code');
        mockUnsecuredVerifyTwoFactorCode.mockRejectedValue(error);

        await expect(
            verifyMFAToken('123456', 'user-123', 'app-789', 'org-456', mockLogData)
        ).rejects.toThrow('Invalid TOTP code');
    });
});
