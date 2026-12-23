import { getUserMFAConfig } from "../helper";
import { checkMFARequired } from "./checkMFARequired";

vi.mock("../helper", () => ({
    getUserMFAConfig: vi.fn(),
}));

const mockGetUserMFAConfig = vi.mocked(getUserMFAConfig);

describe("checkMFARequired", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("requires MFA with the configured method when MFA is enabled", async () => {
        mockGetUserMFAConfig.mockResolvedValue({ enabled: true, method: "totp-app-id" });
        await expect(checkMFARequired({ userId: "user-1" })).resolves.toEqual({ mfaMethod: "totp-app-id" });
    });

    it("falls back to email when MFA is enabled without a method", async () => {
        mockGetUserMFAConfig.mockResolvedValue({ enabled: true, method: undefined } as never);
        await expect(checkMFARequired({ userId: "user-1" })).resolves.toEqual({ mfaMethod: "email" });
    });

    it("does not require MFA when MFA is disabled", async () => {
        mockGetUserMFAConfig.mockResolvedValue({ enabled: false, methdo: null } as never);
        await expect(checkMFARequired({ userId: "user-1" })).resolves.toEqual({ mfaMethod: null });
    });
});
