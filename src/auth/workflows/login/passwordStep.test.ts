import { compare } from 'bcrypt';
import { AuditLogs, Users } from '../../data';
import { LogDebugLevel } from '../../shared/LogDebugLevel.enum';
import { userLogin } from './passwordStep';

const { mockUserFindFirst, mockUserFindUnique, mockOrgFindFirst } = vi.hoisted(() => ({
    mockUserFindFirst: vi.fn(),
    mockOrgFindFirst: vi.fn(),
    mockUserFindUnique: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
    prisma: {
        organisation: { findFirst: mockOrgFindFirst },
        user: { findFirst: mockUserFindFirst, findUnique: mockUserFindUnique },
        $transaction: vi.fn((arr: Promise<unknown>[]) => Promise.all(arr)),
    },
}));

vi.mock('next/headers', () => ({
    headers: vi.fn().mockResolvedValue({
        get: vi.fn().mockReturnValue('192.168.1.1'),
    }),
    cookies: vi.fn().mockResolvedValue({
        get: vi.fn().mockReturnValue(undefined),
    }),
}));

vi.mock('next/server', () => ({
    userAgent: vi.fn().mockReturnValue({ ua: 'test-ua', browser: {}, device: {}, os: {}, engine: {}, cpu: {}, isBot: false }),
}));

vi.mock('timers/promises', () => ({
    setTimeout: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/auth/shared/rateLimiter', async (importActual) => {
    const actual = await importActual<typeof import('@/auth/shared/rateLimiter')>();
    const MockLimiter = class {
        get = vi.fn().mockResolvedValue(null);
        consume = vi.fn().mockResolvedValue({ remainingPoints: 10 });
    };
    return { ...actual, createRateLimiter: () => new MockLimiter() };
});

vi.mock('@/auth/shared/ironSession', () => ({
    getIronSession: vi.fn().mockResolvedValue({ destroy: vi.fn() }),
}));

vi.mock('../../shared/request', async (importActual) => ({
    ...await importActual<typeof import('../../shared/request')>(),
    getIPAddress: vi.fn().mockReturnValue('192.168.1.1'),
}));
vi.mock('../../data/auditLog', () => ({
    logSecurityEntry: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../data/device', async (importActual) => ({
    ...await importActual<typeof import('../../data/device')>(),
    getAccountFromCookies: vi.fn().mockReturnValue({ account: null, accountCookie: null }),
}));

vi.mock('bcrypt', () => ({
    compare: vi.fn().mockResolvedValue(true),
}));

vi.mock('./completeLogin', () => ({
    completeLogin: vi.fn().mockResolvedValue(undefined),
}));

const TEST_ORG_ID = '7f81af2e-a2e7-49f4-8fd9-fabb02666e89';
const TEST_USER_ID = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';

const mockOrganisation = {
    id: TEST_ORG_ID,
    name: 'Test Org',
    acronym: 'org',
    useBeta: false,
};

const mockUser = {
    id: TEST_USER_ID,
    organisationId: TEST_ORG_ID,
    active: true,
    failedLoginCount: 0,
    recDelete: null,
    changePasswordOnLogin: false,
    role: 2,
    name: 'TestUser',
    username: 'testuser',
    email: 'testuser@example.com',
    lastLoginAt: null,
    password: 'hashed-password',
    twoFAEnabled: false,
    default2FAMethod: null,
    recDeleteUser: null,
};

const baseFormData = {
    organisationId: TEST_ORG_ID,
    password: 'password123',
};

afterEach(() => vi.clearAllMocks());

describe('Login – identifier routing', () => {
    beforeEach(() => {
        mockOrgFindFirst.mockResolvedValue(mockOrganisation);
        mockUserFindFirst.mockResolvedValue(mockUser);
        mockUserFindUnique.mockResolvedValue({ password: 'hashed-password' });
    });

    it('queries user by email when identifier contains @', async () => {
        const email = 'testuser@example.com';
        await userLogin({ ...baseFormData, identifier: email });

        expect(mockUserFindFirst).toHaveBeenCalledWith(expect.objectContaining({
            where: { email, organisationId: TEST_ORG_ID },
        }));
    });

    it('queries user by username when identifier does not contain @', async () => {
        const username = 'testuser';
        await userLogin({ ...baseFormData, identifier: username });

        expect(mockUserFindFirst).toHaveBeenCalledWith(expect.objectContaining({
            where: { username, organisationId: TEST_ORG_ID },
        }));
    });

    it('returns loginSuccessful: true for valid email login', async () => {
        const result = await userLogin({ ...baseFormData, identifier: 'testuser@example.com' });
        expect(result).toEqual({ loginSuccessful: true });
    });

    it('returns loginSuccessful: true for valid username login', async () => {
        const result = await userLogin({ ...baseFormData, identifier: 'testuser' });
        expect(result).toEqual({ loginSuccessful: true });
    });

    it('returns AuthenticationFailed when user not found by email', async () => {
        mockUserFindFirst.mockResolvedValue(null);
        const result = await userLogin({ ...baseFormData, identifier: 'noone@example.com' });
        expect(result).toEqual({ loginSuccessful: false, exceptionType: 'AuthenticationFailed' });
    });

    it('returns AuthenticationFailed when user not found by username', async () => {
        mockUserFindFirst.mockResolvedValue(null);
        const result = await userLogin({ ...baseFormData, identifier: 'nonexistent' });
        expect(result).toEqual({ loginSuccessful: false, exceptionType: 'AuthenticationFailed' });
    });

    it.each([
        ['TestUser@Example.COM', { email: 'testuser@example.com' }],
        ['  testuser@example.com ', { email: 'testuser@example.com' }],
        ['TestUser', { username: 'testuser' }],
        [' TESTUSER ', { username: 'testuser' }],
    ])('looks up the identifier "%s" trimmed and lowercased', async (identifier, where) => {
        const result = await userLogin({ ...baseFormData, identifier });

        expect(result).toEqual({ loginSuccessful: true });
        expect(mockUserFindFirst).toHaveBeenCalledWith({ where: { ...where, organisationId: TEST_ORG_ID } });
    });
});

describe('Login – no user to check', () => {
    beforeEach(() => {
        mockOrgFindFirst.mockResolvedValue(mockOrganisation);
        mockUserFindFirst.mockResolvedValue(null);
    });

    const expectOnlyDummyCompare = () => {
        expect(compare).toHaveBeenCalledTimes(1);
        expect(compare).toHaveBeenCalledWith(baseFormData.password, Users.DUMMY_PASSWORD_HASH);
    };

    // mocked compare returns true: a match with the dummy hash must never log anyone in
    it('compares the password with the dummy hash for an unknown user', async () => {
        const result = await userLogin({ ...baseFormData, identifier: 'nonexistent' });
        expect(result).toEqual({ loginSuccessful: false, exceptionType: 'AuthenticationFailed' });
        expectOnlyDummyCompare();
    });

    it('compares the password with the dummy hash for an unknown organisation', async () => {
        mockOrgFindFirst.mockResolvedValue(null);
        const result = await userLogin({ ...baseFormData, identifier: 'nonexistent' });
        expect(result).toEqual({ loginSuccessful: false, exceptionType: 'AuthenticationFailed' });
        expectOnlyDummyCompare();
    });

    it('compares the password with the dummy hash for a deleted user', async () => {
        mockUserFindFirst.mockResolvedValue({ ...mockUser, recDelete: new Date() });
        const result = await userLogin({ ...baseFormData, identifier: 'testuser' });
        expect(result).toEqual({ loginSuccessful: false, exceptionType: 'AuthenticationFailed' });
        expectOnlyDummyCompare();
    });

    it.each(['MyS3cretPassword', 'noone@example.com'])('does not write the typed identifier "%s" to the audit log', async (identifier) => {
        await userLogin({ ...baseFormData, identifier });

        expect(AuditLogs.logSecurityEntry).toHaveBeenCalledTimes(1);
        expect(AuditLogs.logSecurityEntry).toHaveBeenCalledWith(expect.objectContaining({
            action: 'LOGIN_ATTEMPT',
            success: false,
            debugLevel: LogDebugLevel.INFO,
            ipAddress: '192.168.1.1',
            organisationId: TEST_ORG_ID,
        }));
        const written = JSON.stringify(vi.mocked(AuditLogs.logSecurityEntry).mock.calls).toLowerCase();
        expect(written).not.toContain(identifier.toLowerCase());
    });
});
