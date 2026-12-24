import { AuthRole } from '@/lib/AuthRoles';
import { Mock } from 'vitest';
import { issueNewAccessToken } from './accessToken';

describe('issueNewAccessToken', () => {
    const mockSave = vi.fn();
    const mockIronSession: {
        user?: {
            id: string;
            name: string;
            username: string;
            role: number;
            organisationId: string;
            acronym: string;
        };
        sessionId?: string;
        deviceId?: string;
        save: Mock;
    } = {
        user: undefined,
        sessionId: undefined,
        deviceId: undefined,
        save: mockSave,
    };

    const mockUser = {
        id: 'user-123',
        name: 'John Doe',
        username: 'johndoe',
        role: AuthRole.admin,
        changePasswordOnLogin: false
        // ... other User fields not used by function
    };

    const mockOrganisation = {
        id: 'org-456',
        acronym: 'ACME',
        // ... other Organisation fields not used by function
    };

    beforeEach(() => {
        vi.clearAllMocks();
        mockIronSession.user = undefined;
        mockIronSession.sessionId = undefined;
        mockIronSession.deviceId = undefined;
    });

    it('should set ironSession.user with all required fields', async () => {
        await issueNewAccessToken({
            user: mockUser as never,
            sessionId: 'session-789',
            deviceId: 'device-id-123',
            ironSession: mockIronSession as never,
            organisation: mockOrganisation as never,
        });

        expect(mockIronSession.user).toEqual({
            id: 'user-123',
            name: 'John Doe',
            username: 'johndoe',
            role: AuthRole.admin,
            organisationId: 'org-456',
            acronym: 'ACME',
            changePasswordOnLogin: false,
        });
    });

    it('should set ironSession.sessionId', async () => {
        await issueNewAccessToken({
            user: mockUser as never,
            sessionId: 'session-xyz-123',
            deviceId: 'device-id-123',
            ironSession: mockIronSession as never,
            organisation: mockOrganisation as never,
        });

        expect(mockIronSession.sessionId).toBe('session-xyz-123');
    });

    it('should call ironSession.save()', async () => {
        await issueNewAccessToken({
            user: mockUser as never,
            sessionId: 'session-789',
            deviceId: 'device-id-123',
            ironSession: mockIronSession as never,
            organisation: mockOrganisation as never,
        });

        expect(mockSave).toHaveBeenCalledTimes(1);
    });

    it('should map organisation.acronym to session', async () => {
        const orgWithDifferentAcronym = {
            ...mockOrganisation,
            acronym: 'TEST-ORG',
        };

        await issueNewAccessToken({
            user: mockUser as never,
            sessionId: 'session-789',
            deviceId: 'device-id-123',
            ironSession: mockIronSession as never,
            organisation: orgWithDifferentAcronym as never,
        });

        expect(mockIronSession.user?.acronym).toBe('TEST-ORG');
    });

    it('should handle different user roles correctly', async () => {
        const userWithRole = {
            ...mockUser,
            role: AuthRole.inspector,
        };

        await issueNewAccessToken({
            user: userWithRole as never,
            sessionId: 'session-789',
            deviceId: 'device-id-123',
            ironSession: mockIronSession as never,
            organisation: mockOrganisation as never,
        });

        expect(mockIronSession.user?.role).toBe(AuthRole.inspector);
    });

    it('should be async and await save completion', async () => {
        let saveCompleted = false;
        mockSave.mockImplementation(async () => {
            await new Promise(resolve => setTimeout(resolve, 10));
            saveCompleted = true;
        });

        await issueNewAccessToken({
            user: mockUser as never,
            sessionId: 'session-789',
            deviceId: 'device-id-123',
            ironSession: mockIronSession as never,
            organisation: mockOrganisation as never,
        });

        expect(saveCompleted).toBe(true);
    });
});
