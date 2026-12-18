import { prisma } from "@/lib/db";
import { AuthRole } from "@/lib/AuthRoles";
import { AnonymizationMode, CadetStatus } from "@/prisma/client";
import { StaticData } from "../../../../tests/_playwrightConfig/testData/staticDataLoader";
import { ANONYMIZED_CADET_NAME } from "../anonymization/anonymize";
import { resignMemberDirectly } from "./directResignation";

const staticData = new StaticData(0);
const { ids } = staticData;
const wrongOrg = new StaticData(1);

describe('<returnCadetDirectly> Integration Tests', () => {
    beforeEach(async () => {
        await staticData.cleanup.cadet();
        // Reset return configuration before each test
        await prisma.assosiationConfiguration.update({
            where: { assosiationId: staticData.fk_assosiation },
            data: { anonymizationMode: AnonymizationMode.MANUAL, resignationProcessEnabled: false },
        });
    });

    it('should throw when return process is enabled', async () => {
        await prisma.assosiationConfiguration.update({
            where: { assosiationId: staticData.fk_assosiation },
            data: { resignationProcessEnabled: true },
        });

        await expect(
            resignMemberDirectly({ cadetId: ids.cadetIds[0] })
        ).rejects.toThrow("Direct cadet return is disabled when resignation process is enabled");
    });

    describe('when resignation process is enabled but no template exists', () => {
        beforeEach(async () => {
            await prisma.assosiationConfiguration.update({
                where: { assosiationId: staticData.fk_assosiation },
                data: { resignationProcessEnabled: true },
            });
            await prisma.resignationChecklistItem.deleteMany({
                where: { process: { fk_assosiation: staticData.fk_assosiation } },
            });
            await prisma.resignationProcess.deleteMany({
                where: { fk_assosiation: staticData.fk_assosiation },
            });
            await prisma.resignationChecklistItemTemplate.deleteMany({
                where: { fk_assosiation: staticData.fk_assosiation },
            });
            await prisma.resignationProcessTemplate.deleteMany({
                where: { fk_assosiation: staticData.fk_assosiation },
            });
        });
        afterEach(async () => {
            await staticData.cleanup.resignationProcessTemplate();
        });

        it('should allow a direct resignation', async () => {
            const cadetId = ids.cadetIds[0];

            await resignMemberDirectly({ cadetId });

            const cadet = await prisma.cadet.findUniqueOrThrow({ where: { id: cadetId } });
            expect(cadet.status).toBe(CadetStatus.RESIGNED);
            expect(cadet.resignedAt).not.toBeNull();
        });

        it('should ignore templates of other organisations', async () => {
            const wrongOrgTemplates = await prisma.resignationProcessTemplate.count({
                where: { fk_assosiation: wrongOrg.fk_assosiation },
            });
            expect(wrongOrgTemplates).toBeGreaterThan(0);

            await resignMemberDirectly({ cadetId: ids.cadetIds[0] });

            const cadet = await prisma.cadet.findUniqueOrThrow({ where: { id: ids.cadetIds[0] } });
            expect(cadet.status).toBe(CadetStatus.RESIGNED);
        });
    });

    describe('when resignation process is enabled but all templates are soft deleted', () => {
        beforeEach(async () => {
            await prisma.assosiationConfiguration.update({
                where: { assosiationId: staticData.fk_assosiation },
                data: { resignationProcessEnabled: true },
            });
            await prisma.resignationProcessTemplate.updateMany({
                where: { fk_assosiation: staticData.fk_assosiation },
                data: { deletedAt: new Date(), defaultProcess: false },
            });
        });
        afterEach(async () => {
            await staticData.cleanup.resignationProcessTemplate();
        });

        it('should allow a direct resignation because soft deleted templates can not start a process', async () => {
            await resignMemberDirectly({ cadetId: ids.cadetIds[0] });

            const cadet = await prisma.cadet.findUniqueOrThrow({ where: { id: ids.cadetIds[0] } });
            expect(cadet.status).toBe(CadetStatus.RESIGNED);
        });
    });

    it('should throw if cadet is not ACTIVE', async () => {
        const cadetId = ids.cadetIds[10]; // RETURNING status

        await expect(
            resignMemberDirectly({ cadetId })
        ).rejects.toThrow("Cadet is not ACTIVE");
    });

    it('should set cadet status to RESIGNED when anonymizationMode is MANUAL', async () => {
        const cadetId = ids.cadetIds[0]; // ACTIVE cadet

        await resignMemberDirectly({ cadetId });

        const cadet = await prisma.cadet.findUnique({ where: { id: cadetId } });
        expect(cadet!.status).toBe(CadetStatus.RESIGNED);
        expect(cadet!.deletedAt).toBeNull();
        expect(cadet!.resignedAt).not.toBeNull();
        expect(cadet!.firstname).not.toBe(ANONYMIZED_CADET_NAME);
    });

    it('should set cadet status to RESIGNED when anonymizationMode is AFTER_DAYS', async () => {
        await prisma.assosiationConfiguration.update({
            where: { assosiationId: staticData.fk_assosiation },
            data: { anonymizationMode: AnonymizationMode.AFTER_DAYS },
        });

        const cadetId = ids.cadetIds[1]; // ACTIVE cadet

        await resignMemberDirectly({ cadetId });

        const cadet = await prisma.cadet.findUnique({ where: { id: cadetId } });
        expect(cadet!.status).toBe(CadetStatus.RESIGNED);
        expect(cadet!.deletedAt).toBeNull();
        expect(cadet!.resignedAt).not.toBeNull();
    });

    it('should anonymize cadet immediately when anonymizationMode is IMMEDIATELY', async () => {
        await prisma.assosiationConfiguration.update({
            where: { assosiationId: staticData.fk_assosiation },
            data: { anonymizationMode: AnonymizationMode.IMMEDIATELY },
        });

        const cadetId = ids.cadetIds[2]; // ACTIVE cadet

        await resignMemberDirectly({ cadetId });

        const cadet = await prisma.cadet.findUnique({ where: { id: cadetId } });
        expect(cadet!.status).toBe(CadetStatus.DELETED);
        expect(cadet!.firstname).toBe(ANONYMIZED_CADET_NAME);
        expect(cadet!.lastname).toBe(ANONYMIZED_CADET_NAME);
        expect(cadet!.deletedAt).not.toBeNull();
        expect(cadet!.resignedAt).not.toBeNull();
    });

    it('should reject cadet from wrong org', async () => {
        const wrongCadetId = wrongOrg.ids.cadetIds[0];

        await expect(
            resignMemberDirectly({ cadetId: wrongCadetId })
        ).rejects.toThrow();
    });

    it('should reject insufficient role', async () => {
        global.__ROLE__ = AuthRole.user;
        await expect(
            resignMemberDirectly({ cadetId: ids.cadetIds[0] })
        ).rejects.toThrow();
        global.__ROLE__ = undefined;
    });

    it('should set dateReturned on selected uniform items', async () => {
        const cadetId = ids.cadetIds[4]; // ACTIVE, has uniforms
        const selectedUniformIds = [ids.uniformIds[0][21], ids.uniformIds[0][22]];

        await resignMemberDirectly({ cadetId, selectedUniformIds });

        const returnedEntries = await prisma.uniformIssued.findMany({
            where: { fk_cadet: cadetId, fk_uniform: { in: selectedUniformIds }, dateReturned: { not: null } },
        });
        expect(returnedEntries).toHaveLength(2);

        // Non-selected items remain un-returned
        const unselectedEntry = await prisma.uniformIssued.findFirst({
            where: { fk_cadet: cadetId, fk_uniform: ids.uniformIds[0][23], dateReturned: null },
        });
        expect(unselectedEntry).not.toBeNull();
    });

    it('should set dateReturned on selected material items', async () => {
        const cadetId = ids.cadetIds[5]; // ACTIVE, has materials
        const selectedMaterialIds = [ids.materialIds[0], ids.materialIds[4]];

        await resignMemberDirectly({ cadetId, selectedMaterialIds });

        const returnedMaterials = await prisma.materialIssued.findMany({
            where: { fk_cadet: cadetId, fk_material: { in: selectedMaterialIds }, dateReturned: { not: null } },
        });
        expect(returnedMaterials).toHaveLength(2);
    });

    it('should resolve all open cadet deficiencies', async () => {
        const cadetId = ids.cadetIds[3]; // ACTIVE, has open deficiencies

        await resignMemberDirectly({ cadetId });

        const openDeficiencies = await prisma.deficiency.findMany({
            where: { fk_cadet: cadetId, dateResolved: null },
        });
        expect(openDeficiencies).toHaveLength(0);
    });
});
