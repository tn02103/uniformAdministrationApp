import { prismaMock } from "@test-utils/prisma-mock";
import * as Sessions from "./session";

const userId = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";
const organisationId = "org-1";
const tx = prismaMock as never;

describe("Sessions.end", () => {
    beforeEach(() => {
        prismaMock.session.updateMany.mockResolvedValue({ count: 2 });
        prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 3 });
    });

    afterEach(() => vi.clearAllMocks());

    it("revokes only the active refresh tokens of the user and records the reason", async () => {
        await Sessions.end(tx, { userId, organisationId }, "ADMIN_LOGOUT_ALL");

        expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
            where: { userId, status: "active", user: { organisationId } },
            data: { status: "revoked", revokedReason: "ADMIN_LOGOUT_ALL", revokedAt: expect.any(Date) },
        });
    });

    it("ends all valid sessions of the user", async () => {
        await Sessions.end(tx, { userId, organisationId }, "ADMIN_LOGOUT_ALL");

        expect(prismaMock.session.updateMany).toHaveBeenCalledWith({
            where: { userId, valid: true, user: { organisationId } },
            data: { valid: false },
        });
    });

    it("returns the number of ended sessions and revoked tokens", async () => {
        await expect(Sessions.end(tx, { userId, organisationId }, "ADMIN_LOGOUT_ALL"))
            .resolves.toEqual({ sessionCount: 2, refreshTokenCount: 3 });
    });

    it("keeps the given session and its refresh tokens when exceptSessionId is passed", async () => {
        await Sessions.end(tx, { userId, organisationId, exceptSessionId: "session-1" }, "LOGOUT_OTHER_DEVICES");

        expect(prismaMock.session.updateMany).toHaveBeenCalledWith({
            where: { userId, valid: true, user: { organisationId }, NOT: { id: "session-1" } },
            data: { valid: false },
        });
        expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
            where: { userId, status: "active", user: { organisationId }, NOT: { sessionId: "session-1" } },
            data: { status: "revoked", revokedReason: "LOGOUT_OTHER_DEVICES", revokedAt: expect.any(Date) },
        });
    });

    it("ends only the given session and its refresh tokens", async () => {
        await Sessions.end(tx, { sessionId: "session-1" }, "LOGOUT");

        expect(prismaMock.session.updateMany.mock.lastCall![0].where).toEqual({ id: "session-1", valid: true });
        expect(prismaMock.refreshToken.updateMany.mock.lastCall![0].where).toEqual({ sessionId: "session-1", status: "active" });
    });

    it("ends only the sessions of the user on the given device", async () => {
        await Sessions.end(tx, { userId, deviceId: "device-1" }, "NEW_LOGIN");

        expect(prismaMock.session.updateMany.mock.lastCall![0].where).toEqual({ userId, deviceId: "device-1", valid: true });
        expect(prismaMock.refreshToken.updateMany.mock.lastCall![0].where).toEqual({ userId, deviceId: "device-1", status: "active" });
    });
});
