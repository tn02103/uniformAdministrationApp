import type { DbTransactionClient } from "@/lib/db";
import { prismaMock } from "@test-utils/prisma-mock";
import { __unsecuredRevokeAllSessions } from "./revokeAllSessions";

const userId = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";
const organisationId = "org-1";

describe("__unsecuredRevokeAllSessions", () => {
    beforeEach(() => {
        prismaMock.session.updateMany.mockResolvedValue({ count: 2 });
        prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 3 });
    });

    afterEach(() => vi.clearAllMocks());

    it("revokes only the active refresh tokens of the user and records the reason", async () => {
        await __unsecuredRevokeAllSessions(userId, organisationId, "ADMIN_LOGOUT_ALL");

        expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
            where: { userId, status: "active", user: { organisationId } },
            data: { status: "revoked", revokedReason: "ADMIN_LOGOUT_ALL", revokedAt: expect.any(Date) },
        });
    });

    it("ends all valid sessions of the user", async () => {
        await __unsecuredRevokeAllSessions(userId, organisationId, "ADMIN_LOGOUT_ALL");

        expect(prismaMock.session.updateMany).toHaveBeenCalledWith({
            where: { userId, valid: true, user: { organisationId } },
            data: { valid: false },
        });
    });

    it("returns the number of ended sessions and revoked tokens", async () => {
        const result = await __unsecuredRevokeAllSessions(userId, organisationId, "ADMIN_LOGOUT_ALL");

        expect(result).toEqual({ sessionCount: 2, refreshTokenCount: 3 });
    });

    it("runs in its own transaction when no client is given", async () => {
        await __unsecuredRevokeAllSessions(userId, organisationId, "ADMIN_LOGOUT_ALL");

        expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    });

    it("uses the given transaction client instead of opening a new transaction", async () => {
        const tx = {
            session: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
            refreshToken: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
        } as unknown as DbTransactionClient;

        await __unsecuredRevokeAllSessions(userId, organisationId, "ADMIN_LOGOUT_ALL", tx);

        expect(prismaMock.$transaction).not.toHaveBeenCalled();
        expect(tx.session.updateMany).toHaveBeenCalled();
        expect(tx.refreshToken.updateMany).toHaveBeenCalled();
    });

    it("keeps the given session and its refresh tokens when exceptSessionId is passed", async () => {
        await __unsecuredRevokeAllSessions(userId, organisationId, "LOGOUT_OTHER_DEVICES", undefined, "session-1");

        expect(prismaMock.session.updateMany).toHaveBeenCalledWith({
            where: { userId, valid: true, user: { organisationId }, NOT: { id: "session-1" } },
            data: { valid: false },
        });
        expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
            where: { userId, status: "active", user: { organisationId }, NOT: { sessionId: "session-1" } },
            data: { status: "revoked", revokedReason: "LOGOUT_OTHER_DEVICES", revokedAt: expect.any(Date) },
        });
    });
});
