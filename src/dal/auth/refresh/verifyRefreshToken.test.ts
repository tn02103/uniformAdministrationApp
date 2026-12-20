/**
 * Unit Tests for verifyRefreshToken
 * 
 * Tests all validation checks in the refresh token verification process:
 * - Token hash validation
 * - Token status checks (revoked, used, rotated)
 * - Session validity
 * - Session lifetime: absolute end of life and idle expiry (#509)
 * - User status validation
 * - Device binding (deviceId, userId, device secret)
 * - Organization ID matching
 * - Client family (browser / OS name) compared with the login of the session
 */

import { verifyRefreshToken } from './verifyRefreshToken';
import { AuthenticationException } from '@/errors/Authentication';
import { LogDebugLevel } from '../LogDebugLeve.enum';
import { sha256Hex } from '../helper.tokens';
import { handleRefreshTokenReuse } from './handleReuse';
import { deviceSecretMatches } from '../helper';
import { isValid } from 'date-fns';
import dayjs from 'dayjs';
import { createMockAuthExceptionData } from '../__testHelpers__/mockFactories';
import { AuthConfig } from '../config';
import { authMockData, createMockDBToken, getCookieMockFactory, getMockUserAgent, mockUserAgentVariants } from '../__testHelpers__/mockData';
import { prisma } from '@/lib/db';

// Mock dependencies
vi.mock('../helper.tokens', () => ({
    sha256Hex: vi.fn(),
}));

vi.mock('./handleReuse', () => ({
    handleRefreshTokenReuse: vi.fn(),
}));

vi.mock('../helper', async (importOriginal) => ({
    deviceSecretMatches: vi.fn(),
    // real implementation: the family rule itself is part of the verification
    userAgentFamilyChanged: (await importOriginal<typeof import('../helper')>()).userAgentFamilyChanged,
}));

vi.mock('date-fns', () => ({
    isValid: vi.fn(),
}));

const mockSha256Hex = vi.mocked(sha256Hex);
const mockHandleRefreshTokenReuse = vi.mocked(handleRefreshTokenReuse);
const mockDeviceSecretMatches = vi.mocked(deviceSecretMatches);
const mockIsValid = vi.mocked(isValid);
const mockPrisma = vi.mocked(prisma);

describe('verifyRefreshToken - Unit Tests', () => {
    const mockAgent = getMockUserAgent();
    const mockCookies = getCookieMockFactory({
        deviceId: authMockData.deviceId,
        organisationId: authMockData.organisationId,
        refreshToken: authMockData.refreshToken,
    }).cookieFactory();
    const mockLogData = createMockAuthExceptionData();

    const mockAccount = {
        deviceId: authMockData.deviceId,
        deviceSecret: authMockData.deviceSecret,
        organisationId: authMockData.organisationId,
        userId: authMockData.userId,
        lastUsedAt: dayjs().toISOString(),
    };

    beforeEach(() => {
        vi.clearAllMocks();
        
        // Default successful mocks
        mockSha256Hex.mockReturnValue(authMockData.refreshToken);
        mockIsValid.mockReturnValue(true);
        mockDeviceSecretMatches.mockReturnValue(true);
    });

    describe('Token Hash Validation', () => {
        it('should throw CRITICAL exception when token hash does not match', async () => {
            const dbToken = createMockDBToken({ token: 'different-hash-xyz' });
            mockSha256Hex.mockReturnValue('sent-token-hash');

            await expect(
                verifyRefreshToken({
                    dbToken,
                    agent: mockAgent,
                    ipAddress: authMockData.ipAddress,
                    sendToken: authMockData.refreshToken,
                    cookieList: mockCookies,
                    account: mockAccount,
                    logData: mockLogData,
                })
            ).rejects.toThrow(AuthenticationException);

            await expect(
                verifyRefreshToken({
                    dbToken,
                    agent: mockAgent,
                    ipAddress: authMockData.ipAddress,
                    sendToken: authMockData.refreshToken,
                    cookieList: mockCookies,
                    account: mockAccount,
                    logData: mockLogData,
                })
            ).rejects.toMatchObject({
                message: 'Refresh token hash does not match',
                exceptionType: 'AuthenticationFailed',
                debugLevel: LogDebugLevel.WARNING,
            });
        });

        it('should pass validation when token hash matches', async () => {
            const dbToken = createMockDBToken({ token: 'correct-hash-abc' });
            mockSha256Hex.mockReturnValue('correct-hash-abc');

            await expect(verifyRefreshToken({
                dbToken,
                agent: mockAgent,
                ipAddress: authMockData.ipAddress,
                sendToken: authMockData.refreshToken,
                cookieList: mockCookies,
                account: mockAccount,
                logData: mockLogData,
            })).resolves.toBeUndefined();
        });

        it('should throw AuthenticationException without crashing when hashes have different lengths', async () => {
            const dbToken = createMockDBToken({ token: 'short' });
            mockSha256Hex.mockReturnValue('a-much-longer-hash-value');

            await expect(
                verifyRefreshToken({
                    dbToken,
                    agent: mockAgent,
                    ipAddress: authMockData.ipAddress,
                    sendToken: authMockData.refreshToken,
                    cookieList: mockCookies,
                    account: mockAccount,
                    logData: mockLogData,
                })
            ).rejects.toMatchObject({
                message: 'Refresh token hash does not match',
                exceptionType: 'AuthenticationFailed',
                debugLevel: LogDebugLevel.WARNING,
            });
        });
    });

    describe('Token Status Validation', () => {
        it('should throw CRITICAL exception when token is revoked', async () => {
            const dbToken = createMockDBToken({ status: 'revoked' });

            await expect(
                verifyRefreshToken({
                    dbToken,
                    agent: mockAgent,
                    ipAddress: authMockData.ipAddress,
                    sendToken: authMockData.refreshToken,
                    cookieList: mockCookies,
                    account: mockAccount,
                    logData: mockLogData,
                })
            ).rejects.toMatchObject({
                exceptionType: 'AuthenticationFailed',
                debugLevel: LogDebugLevel.CRITICAL,
                message: "Refresh token has been revoked",
            });
        });

        it('should call handleRefreshTokenReuse when token has usedAt timestamp', async () => {
            const dbToken = createMockDBToken({
                usedAt: dayjs().subtract(1, 'second').toDate(),
                usedIpAddress: authMockData.ipAddress,
                usedUserAgent: JSON.stringify(mockAgent),
            });
            mockHandleRefreshTokenReuse.mockImplementation(() => {
                throw new AuthenticationException(
                    'Token reuse detected',
                    'RefreshTokenReuseDetected',
                    LogDebugLevel.CRITICAL,
                    mockLogData
                );
            });

            await expect(
                verifyRefreshToken({
                    dbToken,
                    agent: mockAgent,
                    ipAddress: authMockData.ipAddress,
                    sendToken: 'sent-token',
                    cookieList: mockCookies,
                    account: mockAccount,
                    logData: mockLogData,
                })
            ).rejects.toMatchObject({
                exceptionType: 'RefreshTokenReuseDetected',
            });

            expect(mockHandleRefreshTokenReuse).toHaveBeenCalledWith({
                token: dbToken,
                ipAddress: authMockData.ipAddress,
                agent: mockAgent,
                logData: mockLogData,
            });
        });

        it('should call handleRefreshTokenReuse when token status is rotated', async () => {
            const dbToken = createMockDBToken({
                status: 'rotated',
                usedAt: dayjs().subtract(1, 'second').toDate(),
                usedIpAddress: authMockData.ipAddress,
                usedUserAgent: JSON.stringify(mockAgent),
            });
            mockHandleRefreshTokenReuse.mockImplementation(() => {
                throw new AuthenticationException(
                    'Token reuse detected',
                    'RefreshTokenReuseDetected',
                    LogDebugLevel.CRITICAL,
                    mockLogData
                );
            });

            await expect(
                verifyRefreshToken({
                    dbToken,
                    agent: mockAgent,
                    ipAddress: authMockData.ipAddress,
                    sendToken: 'sent-token',
                    cookieList: mockCookies,
                    account: mockAccount,
                    logData: mockLogData,
                })
            ).rejects.toThrow();

            expect(mockHandleRefreshTokenReuse).toHaveBeenCalled();
        });
    });

    describe('Session Validity', () => {
        it('should throw INFO exception when the session was revoked', async () => {
            const dbToken = createMockDBToken({
                session: { valid: false },
            });

            await expect(
                verifyRefreshToken({
                dbToken,
                agent: mockAgent,
                ipAddress: authMockData.ipAddress,
                sendToken: 'sent-token',
                cookieList: mockCookies,
                account: mockAccount,
                logData: mockLogData,
            })
            ).rejects.toMatchObject({
                message: 'Session has been revoked',
                exceptionType: 'AuthenticationFailed',
                debugLevel: LogDebugLevel.INFO,
            });
        });

        it('should log a token revoked together with its session as INFO, not CRITICAL', async () => {
            const dbToken = createMockDBToken({
                status: 'revoked',
                session: { valid: false },
            });

            await expect(
                verifyRefreshToken({
                dbToken,
                agent: mockAgent,
                ipAddress: authMockData.ipAddress,
                sendToken: 'sent-token',
                cookieList: mockCookies,
                account: mockAccount,
                logData: mockLogData,
            })
            ).rejects.toMatchObject({
                message: 'Session has been revoked',
                debugLevel: LogDebugLevel.INFO,
            });
        });

        it('should pass when session is valid', async () => {
            const dbToken = createMockDBToken({
                session: { valid: true },
            });

            await expect(verifyRefreshToken({
                dbToken,
                agent: mockAgent,
                ipAddress: authMockData.ipAddress,
                sendToken: 'sent-token',
                cookieList: mockCookies,
                account: mockAccount,
                logData: mockLogData,
            })).resolves.toBeUndefined();
        });
    });

    describe('Session Lifetime Validation', () => {
        it('should throw exception when endOfLife is not a valid date', async () => {
            const dbToken = createMockDBToken({
                endOfLife: new Date('invalid'),
            });
            mockIsValid.mockReturnValue(false);

            await expect(
                verifyRefreshToken({
                dbToken,
                agent: mockAgent,
                ipAddress: authMockData.ipAddress,
                sendToken: 'sent-token',
                cookieList: mockCookies,
                account: mockAccount,
                logData: mockLogData,
            })
            ).rejects.toMatchObject({
                message: expect.stringContaining('end of life is invalid'),
                exceptionType: 'AuthenticationFailed',
                debugLevel: LogDebugLevel.WARNING,
            });
        });

        it('should throw INFO exception when the session reached its absolute end of life', async () => {
            const dbToken = createMockDBToken({
                endOfLife: dayjs().add(1, 'day').toDate(),
                session: { absoluteEOL: dayjs().subtract(1, 'minute').toDate() },
            });

            await expect(
                verifyRefreshToken({
                dbToken,
                agent: mockAgent,
                ipAddress: authMockData.ipAddress,
                sendToken: 'sent-token',
                cookieList: mockCookies,
                account: mockAccount,
                logData: mockLogData,
            })
            ).rejects.toMatchObject({
                message: expect.stringContaining('Session expired (absolute)'),
                exceptionType: 'AuthenticationFailed',
                debugLevel: LogDebugLevel.INFO,
            });
        });

        it('should throw INFO exception when the session was idle longer than its idle timeout', async () => {
            const dbToken = createMockDBToken({
                endOfLife: dayjs().subtract(1, 'hour').toDate(),
                session: { absoluteEOL: dayjs().add(20, 'days').toDate() },
            });

            await expect(
                verifyRefreshToken({
                dbToken,
                agent: mockAgent,
                ipAddress: authMockData.ipAddress,
                sendToken: 'sent-token',
                cookieList: mockCookies,
                account: mockAccount,
                logData: mockLogData,
            })
            ).rejects.toMatchObject({
                message: expect.stringContaining('Session expired (idle)'),
                exceptionType: 'AuthenticationFailed',
                debugLevel: LogDebugLevel.INFO,
            });
        });

        it('should pass for a session last used long ago but within its idle timeout', async () => {
            const dbToken = createMockDBToken({
                issuedAt: dayjs().subtract(6, 'days').toDate(),
                endOfLife: dayjs().add(1, 'day').toDate(),
            });

            await expect(verifyRefreshToken({
                dbToken,
                agent: mockAgent,
                ipAddress: authMockData.ipAddress,
                sendToken: 'sent-token',
                cookieList: mockCookies,
                account: mockAccount,
                logData: mockLogData,
            })).resolves.toBeUndefined();
        });

        it('should pass for an active session when only a few minutes of lifetime remain', async () => {
            const dbToken = createMockDBToken({
                endOfLife: dayjs().add(5, 'minutes').toDate(),
                session: {
                    absoluteEOL: dayjs().add(5, 'minutes').toDate(),
                    lastUsedAt: dayjs().subtract(AuthConfig.session.inactive.cutoffMinutes - 5, 'minutes').toDate(),
                },
            });

            await expect(verifyRefreshToken({
                dbToken,
                agent: mockAgent,
                ipAddress: authMockData.ipAddress,
                sendToken: 'sent-token',
                cookieList: mockCookies,
                account: mockAccount,
                logData: mockLogData,
            })).resolves.toBeUndefined();
        });

        it('should throw INFO exception for an inactive session with less than the minimum remaining lifetime', async () => {
            const { cutoffMinutes, minRemainingMinutes } = AuthConfig.session.inactive;
            const dbToken = createMockDBToken({
                endOfLife: dayjs().add(minRemainingMinutes - 10, 'minutes').toDate(),
                session: {
                    absoluteEOL: dayjs().add(minRemainingMinutes - 10, 'minutes').toDate(),
                    lastUsedAt: dayjs().subtract(cutoffMinutes + 5, 'minutes').toDate(),
                },
            });

            await expect(
                verifyRefreshToken({
                dbToken,
                agent: mockAgent,
                ipAddress: authMockData.ipAddress,
                sendToken: 'sent-token',
                cookieList: mockCookies,
                account: mockAccount,
                logData: mockLogData,
            })
            ).rejects.toMatchObject({
                message: expect.stringContaining('Session expired (inactive)'),
                exceptionType: 'AuthenticationFailed',
                debugLevel: LogDebugLevel.INFO,
            });
        });

        it('should pass for an inactive session with more than the minimum remaining lifetime', async () => {
            const { cutoffMinutes, minRemainingMinutes } = AuthConfig.session.inactive;
            const dbToken = createMockDBToken({
                endOfLife: dayjs().add(1, 'day').toDate(),
                session: {
                    absoluteEOL: dayjs().add(minRemainingMinutes + 10, 'minutes').toDate(),
                    lastUsedAt: dayjs().subtract(cutoffMinutes + 5, 'minutes').toDate(),
                },
            });

            await expect(verifyRefreshToken({
                dbToken,
                agent: mockAgent,
                ipAddress: authMockData.ipAddress,
                sendToken: 'sent-token',
                cookieList: mockCookies,
                account: mockAccount,
                logData: mockLogData,
            })).resolves.toBeUndefined();
        });

        it('should only use the absolute end of life for the inactive check, not the refresh token end of life', async () => {
            // the new refresh token gets the full idle window, so a short token end of life does not matter
            const { cutoffMinutes, minRemainingMinutes } = AuthConfig.session.inactive;
            const dbToken = createMockDBToken({
                endOfLife: dayjs().add(minRemainingMinutes - 10, 'minutes').toDate(),
                session: {
                    absoluteEOL: dayjs().add(20, 'days').toDate(),
                    lastUsedAt: dayjs().subtract(cutoffMinutes + 5, 'minutes').toDate(),
                },
            });

            await expect(verifyRefreshToken({
                dbToken,
                agent: mockAgent,
                ipAddress: authMockData.ipAddress,
                sendToken: 'sent-token',
                cookieList: mockCookies,
                account: mockAccount,
                logData: mockLogData,
            })).resolves.toBeUndefined();
        });
    });

    describe('User Status Validation', () => {
        it('should throw WARNING exception when user is not active', async () => {
            const dbToken = createMockDBToken({
                user: { active: false },
            });

            await expect(
                verifyRefreshToken({
                    dbToken,
                    agent: mockAgent,
                    ipAddress: authMockData.ipAddress,
                    sendToken: 'sent-token',
                    cookieList: mockCookies,
                    account: mockAccount,
                    logData: mockLogData,
                })
            ).rejects.toMatchObject({
                message: 'User is not active',
                exceptionType: 'AuthenticationFailed',
                debugLevel: LogDebugLevel.WARNING,
            });
        });

        it('should throw WARNING exception when user has too many failed login attempts', async () => {
            const dbToken = createMockDBToken({
                user: { failedLoginCount: 6 },
            });

            await expect(
                verifyRefreshToken({
                    dbToken,
                    agent: mockAgent,
                    ipAddress: authMockData.ipAddress,
                    sendToken: 'sent-token',
                    cookieList: mockCookies,
                    account: mockAccount,
                    logData: mockLogData,
                })
            ).rejects.toMatchObject({
                message: 'User has to many failed login attempts',
                exceptionType: 'AuthenticationFailed',
                debugLevel: LogDebugLevel.WARNING,
            });
        });

        it('should pass when failedLoginCount is exactly 5', async () => {
            const dbToken = createMockDBToken({
                user: { failedLoginCount: 5 },
            });

            await expect(verifyRefreshToken({
                dbToken,
                agent: mockAgent,
                ipAddress: authMockData.ipAddress,
                sendToken: 'sent-token',
                cookieList: mockCookies,
                account: mockAccount,
                logData: mockLogData,
            })).resolves.toBeUndefined();
        });

        it('should throw WARNING exception when user is soft-deleted', async () => {
            const dbToken = createMockDBToken({
                user: { recDelete: dayjs().subtract(1, 'day').toDate() },
            });

            await expect(
                verifyRefreshToken({
                    dbToken,
                    agent: mockAgent,
                    ipAddress: authMockData.ipAddress,
                    sendToken: 'sent-token',
                    cookieList: mockCookies,
                    account: mockAccount,
                    logData: mockLogData,
                })
            ).rejects.toMatchObject({
                message: 'User is deleted',
                exceptionType: 'AuthenticationFailed',
                debugLevel: LogDebugLevel.WARNING,
            });
        });

        it('should not refuse the refresh when the user must change the password', async () => {
            const dbToken = createMockDBToken({
                user: { changePasswordOnLogin: true },
            });

            await expect(verifyRefreshToken({
                dbToken,
                agent: mockAgent,
                ipAddress: authMockData.ipAddress,
                sendToken: 'sent-token',
                cookieList: mockCookies,
                account: mockAccount,
                logData: mockLogData,
            })).resolves.toBeUndefined();
        });
    });

    describe('Device Binding Validation', () => {
        const callVerify = (dbToken: ReturnType<typeof createMockDBToken>, account = mockAccount) => verifyRefreshToken({
            dbToken,
            agent: mockAgent,
            ipAddress: authMockData.ipAddress,
            sendToken: 'sent-token',
            cookieList: mockCookies,
            account,
            logData: mockLogData,
        });
        const expectDeviceFailure = (promise: Promise<unknown>) => expect(promise).rejects.toMatchObject({
            message: expect.stringContaining('Device validation failed'),
            exceptionType: 'AuthenticationFailed',
            debugLevel: LogDebugLevel.WARNING,
        });

        it('should compare the cookie device secret with the stored hash', async () => {
            await callVerify(createMockDBToken());
            expect(mockDeviceSecretMatches).toHaveBeenCalledWith(authMockData.deviceSecret, authMockData.deviceSecretHash);
        });

        it('should fail when the device secret does not match', async () => {
            mockDeviceSecretMatches.mockReturnValue(false);
            await expectDeviceFailure(callVerify(createMockDBToken()));
        });

        it('should fail when the cookie account belongs to another user', async () => {
            await expectDeviceFailure(callVerify(createMockDBToken(), { ...mockAccount, userId: 'other-user-id' }));
        });

        it('should fail when the device belongs to another user', async () => {
            await expectDeviceFailure(callVerify(createMockDBToken({ device: { userId: 'other-user-id' } })));
        });

        it('should fail when the device is no longer valid', async () => {
            await expectDeviceFailure(callVerify(createMockDBToken({ device: { valid: false } })));
        });
    });

    describe('Organization ID Validation', () => {
        it('should throw WARNING exception when organisation IDs do not match', async () => {
            const dbToken = createMockDBToken({
                user: { organisationId: 'org-id-different' },
            });

            await expect(
                verifyRefreshToken({
                    dbToken,
                    agent: mockAgent,
                    ipAddress: authMockData.ipAddress,
                    sendToken: 'sent-token',
                    cookieList: mockCookies,
                    account: mockAccount,
                    logData: mockLogData,
                })
            ).rejects.toMatchObject({
                message: expect.stringContaining('Organisation ID mismatch'),
                exceptionType: 'AuthenticationFailed',
                debugLevel: LogDebugLevel.WARNING,
            });
        });

        it('should pass when organisation IDs match', async () => {
            const dbToken = createMockDBToken({
                user: { organisationId: 'org-id-123' },
            });

            await expect(verifyRefreshToken({
                dbToken,
                agent: mockAgent,
                ipAddress: authMockData.ipAddress,
                sendToken: 'sent-token',
                cookieList: mockCookies,
                account: mockAccount,
                logData: mockLogData,
            })).resolves.toBeUndefined();
        });
    });

    describe('Complete Validation Chain', () => {
        it('should pass all validations for a valid token', async () => {
            const dbToken = createMockDBToken();

            await expect(verifyRefreshToken({
                dbToken,
                agent: mockAgent,
                ipAddress: authMockData.ipAddress,
                sendToken: 'sent-token',
                cookieList: mockCookies,
                account: mockAccount,
                logData: mockLogData,
            })).resolves.toBeUndefined();
            expect(mockSha256Hex).toHaveBeenCalledWith('sent-token');
            expect(mockDeviceSecretMatches).toHaveBeenCalled();
        });

        it('should fail early and not check the device if token hash fails', async () => {
            const dbToken = createMockDBToken({ token: 'wrong-hash' });

            await expect(
                verifyRefreshToken({
                    dbToken,
                    agent: mockAgent,
                    ipAddress: authMockData.ipAddress,
                    sendToken: 'sent-token',
                    cookieList: mockCookies,
                    account: mockAccount,
                    logData: mockLogData,
                })
            ).rejects.toThrow();

            expect(mockDeviceSecretMatches).not.toHaveBeenCalled();
        });

        it('should fail early and not check the device if user is inactive', async () => {
            const dbToken = createMockDBToken({ user: { active: false } });

            await expect(
                verifyRefreshToken({
                    dbToken,
                    agent: mockAgent,
                    ipAddress: authMockData.ipAddress,
                    sendToken: 'sent-token',
                    cookieList: mockCookies,
                    account: mockAccount,
                    logData: mockLogData,
                })
            ).rejects.toThrow();

            expect(mockDeviceSecretMatches).not.toHaveBeenCalled();
        });
    });

    describe('Client Family Validation', () => {
        const callVerify = (agent: ReturnType<typeof getMockUserAgent>, dbToken = createMockDBToken()) => verifyRefreshToken({
            dbToken,
            agent,
            ipAddress: authMockData.ipAddress,
            sendToken: 'sent-token',
            cookieList: mockCookies,
            account: mockAccount,
            logData: mockLogData,
        });
        const expectFamilyFailure = (promise: Promise<unknown>) => expect(promise).rejects.toMatchObject({
            message: expect.stringContaining('Client family changed'),
            exceptionType: 'AuthenticationFailed',
            debugLevel: LogDebugLevel.WARNING,
        });
        const expectSessionEnded = () => {
            expect(mockPrisma.refreshToken.updateMany).toHaveBeenCalledWith({
                where: { sessionId: authMockData.sessionId, status: 'active' },
                data: { status: 'revoked' },
            });
            expect(mockPrisma.session.update).toHaveBeenCalledWith({
                where: { id: authMockData.sessionId },
                data: { valid: false },
            });
        };

        it('should pass when browser and OS are the same as at login', async () => {
            await expect(callVerify(mockAgent)).resolves.toBeUndefined();
            expect(mockPrisma.session.update).not.toHaveBeenCalled();
            expect(mockPrisma.refreshToken.updateMany).not.toHaveBeenCalled();
        });

        it('should pass after browser and OS version updates', async () => {
            const updated = getMockUserAgent({
                browser: { name: 'Chrome', version: '131', major: '131' },
                os: { name: 'Windows', version: '11' },
            });
            await expect(callVerify(updated)).resolves.toBeUndefined();
        });

        it('should pass when only the device type changes', async () => {
            const otherType = getMockUserAgent({ device: { type: 'tablet', vendor: undefined, model: undefined } });
            await expect(callVerify(otherType)).resolves.toBeUndefined();
        });

        it('should end the session when the browser name differs from the login', async () => {
            const firefox = getMockUserAgent({ browser: { name: 'Firefox', version: '120', major: '120' } });
            await expectFamilyFailure(callVerify(firefox));
            expectSessionEnded();
        });

        it('should end the session when the OS name differs from the login', async () => {
            const linux = getMockUserAgent({ os: { name: 'Linux', version: '6' } });
            await expectFamilyFailure(callVerify(linux));
            expectSessionEnded();
        });

        it('should end the session when the client sends no browser or OS name', async () => {
            const unknown = getMockUserAgent({ browser: { name: undefined }, os: { name: undefined } });
            await expectFamilyFailure(callVerify(unknown));
            expectSessionEnded();
        });

        it('should compare with the user agent of the login (Session.userAgent), not the last used one', async () => {
            // the token was last used by Firefox, the session was created by Firefox / Android: a Firefox / Android refresh matches
            const dbToken = createMockDBToken({
                usedUserAgent: JSON.stringify(mockAgent),
                session: { userAgent: JSON.stringify(mockUserAgentVariants.firefoxMobile) },
            });
            await expect(callVerify(mockUserAgentVariants.firefoxMobile, dbToken)).resolves.toBeUndefined();

            // ... and the Chrome / Windows user agent stored as last used does not
            await expectFamilyFailure(callVerify(mockAgent, dbToken));
        });

        it('should not check the client family when the device validation already failed', async () => {
            mockDeviceSecretMatches.mockReturnValue(false);
            const firefox = getMockUserAgent({ browser: { name: 'Firefox', version: '120', major: '120' } });
            await expect(callVerify(firefox)).rejects.toMatchObject({
                message: expect.stringContaining('Device validation failed'),
            });
            expect(mockPrisma.session.update).not.toHaveBeenCalled();
        });
    });

    describe('Edge Cases', () => {
        it('should handle edge case where endOfLife is exactly now', async () => {
            const now = dayjs();
            const dbToken = createMockDBToken({
                endOfLife: now.subtract(1, 'second').toDate(), // Expired 1 second ago
            });
            mockIsValid.mockReturnValue(true);

            await expect(
                verifyRefreshToken({
                    dbToken,
                    agent: mockAgent,
                    ipAddress: authMockData.ipAddress,
                    sendToken: 'sent-token',
                    cookieList: mockCookies,
                    account: mockAccount,
                    logData: mockLogData,
                })
            ).rejects.toMatchObject({
                message: expect.stringContaining('expired'),
            });
        });
    });
});
