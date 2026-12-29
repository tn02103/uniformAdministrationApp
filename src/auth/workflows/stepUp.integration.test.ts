/**
 * Integration tests of the step-up re-authentication (#824): the check in the generic SA validators, the confirmation with
 * TOTP code or password, its scope and duration, the attempt limit and the audit entries.
 */
import { genericSANoDataValidator } from '@/actions/validations';
import { updateOrganisationMfaConfig } from '@/dal/organisation';
import { adminLogoutUserEverywhere, adminTriggerPasswordReset, createUser, deleteUser, getUserList, updateUser } from '@/dal/user';
import { getRequiredStepUpMethod } from '@/errors/StepUpRequiredException';
import { AuthRole } from '@/lib/AuthRoles';
import { prisma } from '@/lib/db';
import { compare, hash } from 'bcrypt';
import { TOTP, Secret } from 'otpauth';
import { staticData } from '../../../vitest/setup-dal-integration';
import { getHeaderGetMockImplementation, getMockUserAgent } from '../__testHelpers__/mockData';
import * as Limits from '../shared/limits';
import { addTwoFactorApp, removeUnverifiedTwoFactorApp } from './mfa/addApp';
import { removeMfaApp } from './mfa/removeApp';
import { setDefaultMfaMethod, toggleUserMfa } from './mfa/settings';
import { userConfirmStepUp } from './stepUp';

vi.mock('next/headers', () => ({
    cookies: vi.fn(async () => ({ get: vi.fn(), set: vi.fn(), delete: vi.fn(), getAll: vi.fn(() => []), has: vi.fn(() => false) })),
    headers: vi.fn(async () => ({ get: getHeaderGetMockImplementation({ ipAddress: '10.82.4.1' }) })),
}));
vi.mock('next/server', () => ({ userAgent: vi.fn(() => getMockUserAgent()) }));

const PASSWORD = 'StepUp!Pass234';
const APP_ID = '82400000-0000-4000-8000-000000000001';
const UNKNOWN_APP_ID = '82400000-0000-4000-8000-000000000002';
const SECRET = new Secret({ size: 20 }).base32;
const [userId, otherUserId] = staticData.ids.userIds;
const [sessionId, otherSessionId] = staticData.ids.sessionIds;

const currentCode = () => new TOTP({ secret: SECRET, digits: 6, period: 30 }).generate();
const wrongCode = () => String((Number(currentCode()) + 1) % 1_000_000).padStart(6, '0');
const addVerifiedApp = () => prisma.twoFactorApp.create({
    data: { id: APP_ID, userId, appName: 'StepUp', secret: SECRET, verifiedAt: new Date() },
});
const elevatedTill = async (id = sessionId) =>
    (await prisma.session.findUniqueOrThrow({ where: { id } })).elevatedSessionTill;
const stepUpAudit = () => prisma.auditLog.findMany({ where: { userId, action: 'STEP_UP' }, orderBy: { timestamp: 'asc' } });
/** The step-up method an action asks for, or null if it was not refused because of a missing confirmation */
const requestedMethod = async (action: () => Promise<unknown>) => {
    try {
        await action();
        return null;
    } catch (error) {
        return getRequiredStepUpMethod(error);
    }
};

const newUser = { username: 'stepupnew', email: 'stepupnew@test.com', name: 'New', role: AuthRole.user, active: true };

describe('step-up re-authentication (#824)', () => {
    let passwordHash: string;
    beforeAll(async () => {
        passwordHash = await hash(PASSWORD, 4);
    });

    beforeEach(async () => {
        global.__ROLE__ = AuthRole.admin;
        await Limits.StepUp.reset(userId);
        await prisma.auditLog.deleteMany({ where: { userId, action: 'STEP_UP' } });
        await prisma.user.deleteMany({ where: { organisationId: staticData.organisationId, username: newUser.username } });
        await prisma.user.update({ where: { id: userId }, data: { password: passwordHash, failedLoginCount: 0 } });
        await prisma.session.updateMany({ where: { userId: { in: [userId, otherUserId] } }, data: { elevatedSessionTill: null } });
    });

    afterEach(async () => {
        await prisma.twoFactorApp.deleteMany({ where: { userId } });
        await Limits.StepUp.reset(userId);
        global.__ROLE__ = undefined;
        global.__SESSIONID__ = undefined;
    });

    describe('actions without a confirmation', () => {
        const sensitiveActions: [string, () => Promise<unknown>][] = [
            ['addTwoFactorApp', () => addTwoFactorApp({ appName: 'New app' })],
            ['removeMfaApp', () => removeMfaApp({ appId: APP_ID })],
            ['toggleUserMfa (disable)', () => toggleUserMfa({ enabled: false })],
            ['createUser', () => createUser(newUser)],
            ['updateUser', () => updateUser({ ...newUser, id: otherUserId })],
            ['deleteUser', () => deleteUser({ id: otherUserId })],
            ['adminTriggerPasswordReset', () => adminTriggerPasswordReset({ id: otherUserId })],
            ['updateOrganisationMfaConfig', () => updateOrganisationMfaConfig({ twoFactorAuthRule: 'required' })],
        ];
        const snapshot = () => Promise.all([
            prisma.user.findMany({ where: { organisationId: staticData.organisationId }, orderBy: { id: 'asc' }, omit: { password: false } }),
            prisma.twoFactorApp.findMany({ where: { userId } }),
            prisma.organisationConfiguration.findUnique({ where: { organisationId: staticData.organisationId } }),
        ]);

        it.each(sensitiveActions)('%s is refused and changes nothing', async (_name, action) => {
            await addVerifiedApp();
            const before = await snapshot();

            expect(await requestedMethod(action)).toBe('totp');
            expect(await snapshot()).toEqual(before);
        });

        it.each<[string, () => Promise<unknown>]>([
            ['toggleUserMfa (enable)', () => toggleUserMfa({ enabled: true })],
            ['setDefaultMfaMethod', () => setDefaultMfaMethod({ method: 'email' })],
            ['removeUnverifiedTwoFactorApp', () => removeUnverifiedTwoFactorApp({ appId: UNKNOWN_APP_ID })],
            ['adminLogoutUserEverywhere', () => adminLogoutUserEverywhere({ userId: otherUserId })],
            ['getUserList', () => getUserList()],
        ])('%s does not ask for a confirmation', async (_name, action) => {
            expect(await requestedMethod(action)).toBeNull();
        });

        it('toggleUserMfa asks for a confirmation when the input is not a valid "enable"', async () => {
            expect(await requestedMethod(() => toggleUserMfa({ enabled: 'false' as unknown as boolean }))).toBe('password');
        });

        it('genericSANoDataValidator supports requireStepUp too', async () => {
            const validate = () => genericSANoDataValidator(AuthRole.user, { requireStepUp: true });
            expect(await requestedMethod(validate)).toBe('password');

            await prisma.session.updateMany({ where: { userId }, data: { elevatedSessionTill: new Date(Date.now() + 60_000) } });
            expect(await requestedMethod(validate)).toBeNull();
        });

        it('does not ask a user without the required role to confirm', async () => {
            global.__ROLE__ = AuthRole.materialManager;
            await expect(createUser(newUser)).rejects.toThrow('required role');
        });
    });

    describe('confirmation with the password', () => {
        it('is requested from a user without a verified app, an unverified app does not count', async () => {
            await prisma.twoFactorApp.create({ data: { id: APP_ID, userId, appName: 'StepUp', secret: SECRET } });
            expect(await requestedMethod(() => createUser(newUser))).toBe('password');
        });

        it('confirms this session for 15 minutes and logs it as INFO', async () => {
            const before = await prisma.session.findUniqueOrThrow({ where: { id: sessionId } });

            await expect(userConfirmStepUp({ credential: PASSWORD })).resolves.toEqual({ success: true });

            const minutes = ((await elevatedTill())!.getTime() - Date.now()) / 60_000;
            expect(minutes).toBeGreaterThan(14.9);
            expect(minutes).toBeLessThan(15.1);
            const after = await prisma.session.findUniqueOrThrow({ where: { id: sessionId } });
            expect(after.absoluteEOL).toEqual(before.absoluteEOL);
            expect(await stepUpAudit()).toMatchObject([{ state: 'SUCCESS', debugLevel: 1 }]);
            await expect(createUser(newUser)).resolves.toMatchObject({ success: true });
        });

        it('refuses a wrong password, logs it as INFO and does not count it towards the lockout', async () => {
            await expect(userConfirmStepUp({ credential: 'wrong' })).resolves.toEqual({
                error: { formElement: 'credential', message: 'custom.auth.stepUp.passwordInvalid' },
            });

            expect(await elevatedTill()).toBeNull();
            expect(await stepUpAudit()).toMatchObject([{ state: 'FAILURE', debugLevel: 1 }]);
            const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
            expect(user).toMatchObject({ failedLoginCount: 0, active: true });
        });
    });

    describe('confirmation with a TOTP app', () => {
        beforeEach(async () => { await addVerifiedApp(); });

        it('accepts a valid code only once', async () => {
            const credential = currentCode();
            await expect(userConfirmStepUp({ credential })).resolves.toEqual({ success: true });
            expect(await elevatedTill()).not.toBeNull();

            await prisma.session.update({ where: { id: sessionId }, data: { elevatedSessionTill: null } });
            await expect(userConfirmStepUp({ credential })).resolves.toMatchObject({ error: { message: 'custom.auth.stepUp.totpInvalid' } });
            expect(await elevatedTill()).toBeNull();
        });

        it.each([
            ['the correct password', () => PASSWORD],
            ['a wrong code', wrongCode],
        ])('refuses %s', async (_name, credential) => {
            expect(await compare(PASSWORD, passwordHash)).toBe(true);
            await expect(userConfirmStepUp({ credential: credential() })).resolves.toMatchObject({
                error: { message: 'custom.auth.stepUp.totpInvalid' },
            });
            expect(await elevatedTill()).toBeNull();
        });
    });

    describe('scope and duration', () => {
        it('is valid only in the session where it was made', async () => {
            await userConfirmStepUp({ credential: PASSWORD });
            expect(await elevatedTill(otherSessionId)).toBeNull();

            global.__SESSIONID__ = otherSessionId;
            expect(await requestedMethod(() => createUser(newUser))).toBe('password');
        });

        it('is refused again after it expired', async () => {
            await prisma.session.update({ where: { id: sessionId }, data: { elevatedSessionTill: new Date(Date.now() - 2000) } });
            expect(await requestedMethod(() => createUser(newUser))).toBe('password');
        });
    });

    describe('attempt limit', () => {
        it('blocks after 5 failed attempts, even with the correct password, and logs one WARNING', async () => {
            for (let i = 0; i < 5; i++) {
                await userConfirmStepUp({ credential: 'wrong' });
            }
            for (let i = 0; i < 2; i++) {
                await expect(userConfirmStepUp({ credential: PASSWORD })).resolves.toMatchObject({
                    error: { message: 'custom.auth.stepUp.tooManyRequests' },
                });
            }
            expect(await elevatedTill()).toBeNull();
            expect((await stepUpAudit()).filter(entry => entry.debugLevel === 2)).toHaveLength(1);
        });

        it('parallel guesses cannot exceed the limit', async () => {
            const results = await Promise.all(Array.from({ length: 8 }, () => userConfirmStepUp({ credential: 'wrong' })));
            const messages = results.map(r => 'error' in r ? r.error.message : 'success');
            expect(messages.filter(m => m === 'custom.auth.stepUp.passwordInvalid')).toHaveLength(5);
            expect(messages.filter(m => m === 'custom.auth.stepUp.tooManyRequests')).toHaveLength(3);
        });

        it('a successful confirmation resets the counter', async () => {
            for (let i = 0; i < 4; i++) await userConfirmStepUp({ credential: 'wrong' });
            await expect(userConfirmStepUp({ credential: PASSWORD })).resolves.toEqual({ success: true });
            await expect(userConfirmStepUp({ credential: 'wrong' })).resolves.toMatchObject({
                error: { message: 'custom.auth.stepUp.passwordInvalid' },
            });
        });
    });
});
