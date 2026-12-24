import { AuthRole } from "@/lib/AuthRoles";
import { isMfaRequired } from "./isMfaRequired";

describe("isMfaRequired", () => {
    const user = (twoFAEnabled: boolean, role: AuthRole) => ({ twoFAEnabled, role });

    it("requires MFA when the user enabled it, whatever the organisation rule", () => {
        expect(isMfaRequired({ user: user(true, AuthRole.user), organisationConfiguration: null })).toBe(true);
        expect(isMfaRequired({ user: user(true, AuthRole.user), organisationConfiguration: { twoFactorAuthRule: "optional" } })).toBe(true);
    });

    it("requires MFA for every user when the organisation rule is `required`", () => {
        expect(isMfaRequired({ user: user(false, AuthRole.user), organisationConfiguration: { twoFactorAuthRule: "required" } })).toBe(true);
    });

    it.each([
        [AuthRole.admin, true],
        [AuthRole.materialManager, false],
        [AuthRole.inspector, false],
        [AuthRole.user, false],
    ])("rule `administrators`: role %s requires MFA: %s", (role, expected) => {
        expect(isMfaRequired({ user: user(false, role), organisationConfiguration: { twoFactorAuthRule: "administrators" } })).toBe(expected);
    });

    it("does not require MFA when the rule is `optional` and the user did not enable it", () => {
        expect(isMfaRequired({ user: user(false, AuthRole.admin), organisationConfiguration: { twoFactorAuthRule: "optional" } })).toBe(false);
    });

    // the old getUserMFAConfig returned `{ enabled: false, methdo: null }` (typo) in this case
    it("returns a plain false when the organisation has no configuration", () => {
        expect(isMfaRequired({ user: user(false, AuthRole.admin), organisationConfiguration: null })).toBe(false);
    });
});
