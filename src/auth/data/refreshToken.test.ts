import { prismaMock } from "@test-utils/prisma-mock";
import * as RefreshTokens from "./refreshToken";

describe("RefreshTokens.revokeActive", () => {
    beforeEach(() => {
        prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 3 });
    });

    afterEach(() => vi.clearAllMocks());

    it("records status, reason and time of the revocation and returns the number of tokens", async () => {
        const at = new Date("2026-12-20T10:00:00Z");
        await expect(RefreshTokens.revokeActive(prismaMock as never, { tokenFamilyId: "family-1" }, "REUSE_SUSPECTED", at)).resolves.toBe(3);
        expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
            where: { tokenFamilyId: "family-1", status: "active" },
            data: { status: "revoked", revokedReason: "REUSE_SUSPECTED", revokedAt: at },
        });
    });

    it("defaults revokedAt to now", async () => {
        const before = Date.now();
        await RefreshTokens.revokeActive(prismaMock as never, { userId: "user-1" }, "PASSWORD_CHANGE");
        const { revokedAt } = prismaMock.refreshToken.updateMany.mock.lastCall![0].data;
        expect(revokedAt.getTime()).toBeGreaterThanOrEqual(before);
    });
});
