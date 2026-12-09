import { getUserMFAConfig, RiskLevel } from "../helper";
import { checkMFARequired } from "./checkMFARequired";

vi.mock("../helper", () => ({
    getUserMFAConfig: vi.fn(),
    RiskLevel: { LOW: 0, MEDIUM: 1, HIGH: 2, SEVERE: 3 },
}));

const mockGetUserMFAConfig = vi.mocked(getUserMFAConfig);

describe("checkMFARequired", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it.each([RiskLevel.LOW, RiskLevel.MEDIUM, RiskLevel.HIGH, RiskLevel.SEVERE])(
        "requires MFA for every risk level (%s) when MFA is enabled",
        async (riskLevel) => {
            mockGetUserMFAConfig.mockResolvedValue({ enabled: true, method: "totp-app-id" });
            await expect(checkMFARequired({ userId: "user-1", riskLevel })).resolves.toEqual({ mfaMethod: "totp-app-id" });
        }
    );

    it.each([RiskLevel.LOW, RiskLevel.MEDIUM, RiskLevel.HIGH])(
        "does not require MFA for risk level %s when MFA is disabled",
        async (riskLevel) => {
            mockGetUserMFAConfig.mockResolvedValue({ enabled: false, methdo: null } as never);
            await expect(checkMFARequired({ userId: "user-1", riskLevel })).resolves.toEqual({ mfaMethod: null });
        }
    );

    it("requires email MFA on SEVERE risk even when MFA is disabled", async () => {
        mockGetUserMFAConfig.mockResolvedValue({ enabled: false, methdo: null } as never);
        await expect(checkMFARequired({ userId: "user-1", riskLevel: RiskLevel.SEVERE })).resolves.toEqual({ mfaMethod: "email" });
    });
});
