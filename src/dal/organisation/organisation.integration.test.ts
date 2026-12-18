import { AuthRole } from "@/lib/AuthRoles";
import { staticData, wrongOrganisation } from "../../../vitest/setup-dal-integration";
import { getAnonymizationConfig } from "./getAnonymizationConfig";
import { updateAnonymizationConfig } from "./updateAnonymizationConfig";
import { prisma } from "@/lib/db";

afterEach(async () => {
    // Reset organisation configuration to static data defaults after each test
    await prisma.organisationConfiguration.update({
        where: { organisationId: staticData.organisationId },
        data: {
            resignationProcessEnabled: staticData.data.organisationConfiguration.resignationProcessEnabled,
            anonymizationMode: staticData.data.organisationConfiguration.anonymizationMode,
            anonymizationDelayDays: staticData.data.organisationConfiguration.anonymizationDelayDays,
        },
    });
});

describe("getAnonymizationConfig", () => {

    beforeAll(() => {
        global.__ROLE__ = AuthRole.admin;
        global.__ORGANISATION__ = staticData.organisationId;
    });
    afterAll(() => {
        delete global.__ROLE__;
        delete global.__ORGANISATION__;
    });

    it("should return the anonymization configuration for the session org", async () => {
        const result = await getAnonymizationConfig();

        expect(result).toEqual({
            resignationProcessEnabled: staticData.data.organisationConfiguration.resignationProcessEnabled,
            anonymizationMode: staticData.data.organisationConfiguration.anonymizationMode,
            anonymizationDelayDays: staticData.data.organisationConfiguration.anonymizationDelayDays,
        });
    });

    it("should return the correct org's config when session switches to a different org", async () => {
        global.__ORGANISATION__ = wrongOrganisation.organisationId;

        const result = await getAnonymizationConfig();

        expect(result).toEqual({
            resignationProcessEnabled: wrongOrganisation.data.organisationConfiguration.resignationProcessEnabled,
            anonymizationMode: wrongOrganisation.data.organisationConfiguration.anonymizationMode,
            anonymizationDelayDays: wrongOrganisation.data.organisationConfiguration.anonymizationDelayDays,
        });

        global.__ORGANISATION__ = staticData.organisationId;
    });

    it("should reject requests with insufficient role", async () => {
        global.__ROLE__ = AuthRole.user;

        await expect(getAnonymizationConfig()).rejects.toThrow();

        global.__ROLE__ = AuthRole.admin;
    });
});

describe("updateAnonymizationConfig", () => {

    beforeAll(() => {
        global.__ROLE__ = AuthRole.admin;
        global.__ORGANISATION__ = staticData.organisationId;
    });
    afterAll(() => {
        delete global.__ROLE__;
        delete global.__ORGANISATION__;
    });

    it("should update resignationProcessEnabled", async () => {
        const result = await updateAnonymizationConfig({ resignationProcessEnabled: true });

        expect(result.resignationProcessEnabled).toBe(true);

        const dbRecord = await prisma.organisationConfiguration.findUniqueOrThrow({
            where: { organisationId: staticData.organisationId },
            select: { resignationProcessEnabled: true },
        });
        expect(dbRecord.resignationProcessEnabled).toBe(true);
    });

    describe("without any resignation process template", () => {
        beforeEach(async () => {
            await prisma.organisationConfiguration.update({
                where: { organisationId: staticData.organisationId },
                data: { resignationProcessEnabled: false },
            });
            await prisma.resignationChecklistItem.deleteMany({ where: { process: { organisationId: staticData.organisationId } } });
            await prisma.resignationProcess.deleteMany({ where: { organisationId: staticData.organisationId } });
            await prisma.resignationChecklistItemTemplate.deleteMany({ where: { organisationId: staticData.organisationId } });
            await prisma.resignationProcessTemplate.deleteMany({ where: { organisationId: staticData.organisationId } });
        });
        afterEach(async () => {
            await staticData.cleanup.resignationProcessTemplate();
        });

        it("should reject enabling the resignation process", async () => {
            await expect(
                updateAnonymizationConfig({ resignationProcessEnabled: true })
            ).rejects.toThrow("Resignation process can not be enabled without any process template");

            const dbRecord = await prisma.organisationConfiguration.findUniqueOrThrow({
                where: { organisationId: staticData.organisationId },
            });
            expect(dbRecord.resignationProcessEnabled).toBe(false);
        });

        it("should still allow disabling the resignation process and other changes", async () => {
            const result = await updateAnonymizationConfig({ resignationProcessEnabled: false, anonymizationMode: "IMMEDIATELY" });

            expect(result.resignationProcessEnabled).toBe(false);
            expect(result.anonymizationMode).toBe("IMMEDIATELY");
        });
    });

    describe("with only soft deleted resignation process templates", () => {
        beforeEach(async () => {
            await prisma.organisationConfiguration.update({
                where: { organisationId: staticData.organisationId },
                data: { resignationProcessEnabled: false },
            });
            await prisma.resignationProcessTemplate.updateMany({
                where: { organisationId: staticData.organisationId },
                data: { deletedAt: new Date(), defaultProcess: false },
            });
        });
        afterEach(async () => {
            await staticData.cleanup.resignationProcessTemplate();
        });

        it("should reject enabling the resignation process when soft deleted templates are counted as usable", async () => {
            await expect(
                updateAnonymizationConfig({ resignationProcessEnabled: true })
            ).rejects.toThrow("Resignation process can not be enabled without any process template");

            const dbRecord = await prisma.organisationConfiguration.findUniqueOrThrow({
                where: { organisationId: staticData.organisationId },
            });
            expect(dbRecord.resignationProcessEnabled).toBe(false);
        });
    });

    it("should update anonymizationMode to AFTER_DAYS with valid delay", async () => {
        const result = await updateAnonymizationConfig({
            anonymizationMode: "AFTER_DAYS",
            anonymizationDelayDays: 10,
        });

        expect(result.anonymizationMode).toBe("AFTER_DAYS");
        expect(result.anonymizationDelayDays).toBe(10);
    });

    it("should update anonymizationMode to IMMEDIATELY without delay", async () => {
        const result = await updateAnonymizationConfig({ anonymizationMode: "IMMEDIATELY" });

        expect(result.anonymizationMode).toBe("IMMEDIATELY");
    });

    it("should reject AFTER_DAYS mode without anonymizationDelayDays", async () => {
        await expect(
            updateAnonymizationConfig({ anonymizationMode: "AFTER_DAYS" })
        ).rejects.toThrow();
    });

    it("should only update the session org's config and not affect another org", async () => {
        await updateAnonymizationConfig({ resignationProcessEnabled: true });

        const otherOrgRecord = await prisma.organisationConfiguration.findUniqueOrThrow({
            where: { organisationId: wrongOrganisation.organisationId },
            select: { resignationProcessEnabled: true },
        });
        expect(otherOrgRecord.resignationProcessEnabled).toBe(
            wrongOrganisation.data.organisationConfiguration.resignationProcessEnabled
        );
    });

    it("should reject requests with insufficient role", async () => {
        global.__ROLE__ = AuthRole.materialManager;

        await expect(updateAnonymizationConfig({ anonymizationMode: "MANUAL" })).rejects.toThrow();

        global.__ROLE__ = AuthRole.admin;
    });
});
