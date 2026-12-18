import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { getIronSession, IronSessionUser } from "@/lib/ironSession";
import { staticData, wrongOrganisation } from "../../../../vitest/setup-dal-integration";
import { getValidSessionUser } from "./getValidSessionUser";

const MISSING_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeee99";

const userId = staticData.ids.userIds[0];
const sessionId = staticData.ids.sessionIds[0]; // valid session of userIds[0]

const sessionUser = (overrides: Partial<IronSessionUser> = {}): IronSessionUser => ({
    id: userId,
    name: "Test User",
    username: "test4",
    role: AuthRole.admin,
    acronym: staticData.data.organisation.acronym,
    organisationId: staticData.organisationId,
    ...overrides,
});

const mockSession = (session: { user?: IronSessionUser; sessionId?: string }) => {
    vi.mocked(getIronSession).mockImplementation(
        () => session as unknown as ReturnType<typeof getIronSession>
    );
};

describe("getValidSessionUser", () => {
    afterEach(async () => {
        vi.mocked(getIronSession).mockReset();
        await prisma.user.update({ where: { id: userId }, data: { active: true } });
        await prisma.session.update({ where: { id: sessionId }, data: { valid: true } });
        await prisma.organisation.update({
            where: { id: staticData.organisationId },
            data: { acronym: staticData.data.organisation.acronym },
        });
    });

    it("returns user and organisation for a valid session", async () => {
        const user = sessionUser();
        mockSession({ user, sessionId });

        const result = await getValidSessionUser();

        expect(result).not.toBeNull();
        expect(result?.user).toEqual(user);
        expect(result?.organisation.id).toBe(staticData.organisationId);
    });

    it("returns null without a session user", async () => {
        mockSession({ sessionId });

        await expect(getValidSessionUser()).resolves.toBeNull();
    });

    it("returns null when the cookie has no sessionId", async () => {
        mockSession({ user: sessionUser() });

        await expect(getValidSessionUser()).resolves.toBeNull();
    });

    it("returns null when the cookie's organisation does not exist (stale cookie after DB reset)", async () => {
        mockSession({ user: sessionUser({ organisationId: MISSING_ID }), sessionId });

        await expect(getValidSessionUser()).resolves.toBeNull();
    });

    it("returns null when the cookie's user does not exist", async () => {
        mockSession({ user: sessionUser({ id: MISSING_ID }), sessionId });

        await expect(getValidSessionUser()).resolves.toBeNull();
    });

    it("returns null when the user is inactive", async () => {
        await prisma.user.update({ where: { id: userId }, data: { active: false } });
        mockSession({ user: sessionUser(), sessionId });

        await expect(getValidSessionUser()).resolves.toBeNull();
    });

    it("returns null when the DB session is invalid", async () => {
        await prisma.session.update({ where: { id: sessionId }, data: { valid: false } });
        mockSession({ user: sessionUser(), sessionId });

        await expect(getValidSessionUser()).resolves.toBeNull();
    });

    it("returns null when the DB session does not exist", async () => {
        mockSession({ user: sessionUser(), sessionId: MISSING_ID });

        await expect(getValidSessionUser()).resolves.toBeNull();
    });

    it("returns null when the session belongs to another user", async () => {
        mockSession({ user: sessionUser({ id: staticData.ids.userIds[1] }), sessionId });

        await expect(getValidSessionUser()).resolves.toBeNull();
    });

    it("returns null when the cookie's acronym no longer matches the organisation", async () => {
        await prisma.organisation.update({
            where: { id: staticData.organisationId },
            data: { acronym: "zzzz" },
        });
        mockSession({ user: sessionUser(), sessionId });

        await expect(getValidSessionUser()).resolves.toBeNull();
    });

    it("returns null when the user is claimed to be in another organisation", async () => {
        mockSession({
            user: sessionUser({
                organisationId: wrongOrganisation.organisationId,
                acronym: wrongOrganisation.data.organisation.acronym,
            }),
            sessionId,
        });

        await expect(getValidSessionUser()).resolves.toBeNull();
    });
});
