import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { staticData, wrongOrganisation } from "../../../../vitest/setup-dal-integration";
import { getMfaConfig } from "./get";
import { updateMfaConfig } from "./update";

const defaultRule = staticData.data.organisationConfiguration.twoFactorAuthRule;

beforeAll(() => {
    global.__ROLE__ = AuthRole.admin;
});
afterAll(() => {
    delete global.__ROLE__;
});
afterEach(async () => {
    global.__ROLE__ = AuthRole.admin;
    await prisma.organisationConfiguration.update({
        where: { organisationId: staticData.organisationId },
        data: { twoFactorAuthRule: defaultRule },
    });
});

describe("getMfaConfig", () => {
    it("returns the 2FA rule of the session organisation", async () => {
        await prisma.organisationConfiguration.update({
            where: { organisationId: staticData.organisationId },
            data: { twoFactorAuthRule: "administrators" },
        });

        await expect(getMfaConfig()).resolves.toEqual({ twoFactorAuthRule: "administrators" });
    });

    it("rejects roles below admin", async () => {
        global.__ROLE__ = AuthRole.materialManager;
        await expect(getMfaConfig()).rejects.toThrow();
    });
});

describe("updateMfaConfig", () => {
    it.each(["optional", "administrators", "required"] as const)("persists rule %s", async (rule) => {
        const result = await updateMfaConfig({ twoFactorAuthRule: rule });
        expect(result).toEqual({ twoFactorAuthRule: rule });

        const dbConfig = await prisma.organisationConfiguration.findUniqueOrThrow({
            where: { organisationId: staticData.organisationId },
        });
        expect(dbConfig.twoFactorAuthRule).toBe(rule);
    });

    it("does not modify another organisation's configuration", async () => {
        const before = await prisma.organisationConfiguration.findUniqueOrThrow({
            where: { organisationId: wrongOrganisation.organisationId },
        });

        await updateMfaConfig({ twoFactorAuthRule: before.twoFactorAuthRule === "required" ? "optional" : "required" });

        const after = await prisma.organisationConfiguration.findUniqueOrThrow({
            where: { organisationId: wrongOrganisation.organisationId },
        });
        expect(after.twoFactorAuthRule).toBe(before.twoFactorAuthRule);
    });

    it("rejects an invalid rule", async () => {
        await expect(
            // @ts-expect-error testing invalid input
            updateMfaConfig({ twoFactorAuthRule: "everyone" })
        ).rejects.toThrow();
    });

    it("rejects roles below admin and leaves the rule unchanged", async () => {
        global.__ROLE__ = AuthRole.materialManager;
        await expect(updateMfaConfig({ twoFactorAuthRule: "required" })).rejects.toThrow();

        const dbConfig = await prisma.organisationConfiguration.findUniqueOrThrow({
            where: { organisationId: staticData.organisationId },
        });
        expect(dbConfig.twoFactorAuthRule).toBe(defaultRule);
    });
});
