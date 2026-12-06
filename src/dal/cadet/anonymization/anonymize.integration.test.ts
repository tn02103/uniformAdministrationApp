import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { CadetStatus } from "@/prisma/client";
import { staticData, wrongOrganisation } from "../../../../vitest/setup-dal-integration";
import { ANONYMIZED_CADET_NAME, __unsecuredAnonymizeCadet } from "./anonymize";
import { anonymizeCadet } from "./index";

const { ids } = staticData;
const wrongOrg = wrongOrganisation;

/** Prisma results do not deep-equal each other across queries, so compare their serialized form. */
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

const resignedCadetId = ids.cadetIds[11]; // RESIGNED, finished resignation process[1]

describe('<anonymizeCadet> Integration Tests', () => {
    beforeEach(async () => {
        await staticData.cleanup.cadet();
        global.__ROLE__ = AuthRole.admin;
    });
    afterEach(() => {
        global.__ROLE__ = undefined;
    });
    afterAll(async () => {
        await staticData.cleanup.cadet();
    });

    it('should remove all personal data and set status DELETED', async () => {
        await prisma.cadet.update({ where: { id: resignedCadetId }, data: { comment: "personal note" } });
        await prisma.resignationProcess.update({
            where: { id: ids.resignationProcessIds[1] },
            data: { inspectorComment: "moved to Berlin" },
        });
        const before = await prisma.cadet.findUniqueOrThrow({ where: { id: resignedCadetId } });

        await anonymizeCadet({ cadetId: resignedCadetId });

        const cadet = await prisma.cadet.findUniqueOrThrow({ where: { id: resignedCadetId } });
        expect(cadet.firstname).toBe(ANONYMIZED_CADET_NAME);
        expect(cadet.lastname).toBe(ANONYMIZED_CADET_NAME);
        expect(cadet.comment).toBe("");
        expect(cadet.status).toBe(CadetStatus.DELETED);
        expect(cadet.deletedAt).not.toBeNull();
        expect(cadet.resignedAt).toEqual(before.resignedAt);
        expect(cadet.createdAt).toEqual(before.createdAt);

        const process = await prisma.resignationProcess.findUniqueOrThrow({ where: { id: ids.resignationProcessIds[1] } });
        expect(process.inspectorComment).toBeNull();
        expect(process.finishedAt).not.toBeNull();
    });

    it('should keep all historical relations', async () => {
        const countRelations = () => Promise.all([
            prisma.uniformIssued.count({ where: { fk_cadet: resignedCadetId } }),
            prisma.materialIssued.count({ where: { fk_cadet: resignedCadetId } }),
            prisma.cadetInspection.count({ where: { fk_cadet: resignedCadetId } }),
            prisma.deficiency.count({ where: { fk_cadet: resignedCadetId } }),
            prisma.resignationProcess.count({ where: { cadetId: resignedCadetId } }),
            prisma.resignationChecklistItem.count({ where: { process: { cadetId: resignedCadetId } } }),
        ]);
        const before = await countRelations();
        expect(before[0]).toBeGreaterThan(0);

        await anonymizeCadet({ cadetId: resignedCadetId });

        expect(await countRelations()).toEqual(before);
    });

    it('should not change other cadets', async () => {
        // Only the orgs of this worker: other workers change their own cadets at the same time
        const where = { id: { not: resignedCadetId }, organisationId: { in: [staticData.organisationId, wrongOrg.organisationId] } };
        const before = await prisma.cadet.findMany({ where, orderBy: { id: "asc" } });

        await anonymizeCadet({ cadetId: resignedCadetId });

        const after = await prisma.cadet.findMany({ where, orderBy: { id: "asc" } });
        expect(plain(after)).toEqual(plain(before));
    });

    it.each([
        ["ACTIVE", 0],
        ["RESIGNING", 10],
    ])('should reject a %s cadet', async (_, index) => {
        const cadetId = ids.cadetIds[index];
        const before = await prisma.cadet.findUniqueOrThrow({ where: { id: cadetId } });

        await expect(anonymizeCadet({ cadetId })).rejects.toThrow("Cadet is not RESIGNED");

        const after = await prisma.cadet.findUniqueOrThrow({ where: { id: cadetId } });
        expect(plain(after)).toEqual(plain(before));
    });

    it('should reject a DELETED cadet', async () => {
        // rejected by the validator already, since deleted cadets are not part of the organisation anymore
        await expect(anonymizeCadet({ cadetId: ids.cadetIds[8] })).rejects.toThrow();
    });

    it('should reject a second anonymization', async () => {
        await anonymizeCadet({ cadetId: resignedCadetId });
        await expect(anonymizeCadet({ cadetId: resignedCadetId })).rejects.toThrow();
    });

    it('should throw when called internally for an already anonymized cadet', async () => {
        await __unsecuredAnonymizeCadet(resignedCadetId, staticData.organisationId);
        await expect(
            __unsecuredAnonymizeCadet(resignedCadetId, staticData.organisationId)
        ).rejects.toThrow("Cadet is not RESIGNED");
    });

    it('should reject a cadet from another org', async () => {
        const wrongCadetId = wrongOrg.ids.cadetIds[11];

        await expect(anonymizeCadet({ cadetId: wrongCadetId })).rejects.toThrow();

        const cadet = await prisma.cadet.findUniqueOrThrow({ where: { id: wrongCadetId } });
        expect(cadet.status).toBe(CadetStatus.RESIGNED);
        expect(cadet.firstname).not.toBe(ANONYMIZED_CADET_NAME);
    });

    it('should allow a material manager to anonymize', async () => {
        global.__ROLE__ = AuthRole.materialManager;
        await anonymizeCadet({ cadetId: resignedCadetId });

        const cadet = await prisma.cadet.findUniqueOrThrow({ where: { id: resignedCadetId } });
        expect(cadet.status).toBe(CadetStatus.DELETED);
    });

    it('should reject roles below material manager', async () => {
        global.__ROLE__ = AuthRole.inspector;
        await expect(anonymizeCadet({ cadetId: resignedCadetId })).rejects.toThrow();

        const cadet = await prisma.cadet.findUniqueOrThrow({ where: { id: resignedCadetId } });
        expect(cadet.status).toBe(CadetStatus.RESIGNED);
    });

    it('should reject an invalid cadetId', async () => {
        await expect(anonymizeCadet({ cadetId: "not-a-uuid" })).rejects.toThrow();
    });
});

describe('<__unsecuredAnonymizeCadet> Integration Tests', () => {
    beforeEach(async () => {
        await staticData.cleanup.cadet();
    });
    afterAll(async () => {
        await staticData.cleanup.cadet();
    });

    it('should anonymize without a transaction client', async () => {
        await __unsecuredAnonymizeCadet(resignedCadetId, staticData.organisationId);

        const cadet = await prisma.cadet.findUniqueOrThrow({ where: { id: resignedCadetId } });
        expect(cadet.status).toBe(CadetStatus.DELETED);
    });

    it('should not anonymize a cadet of another org', async () => {
        await expect(
            __unsecuredAnonymizeCadet(wrongOrg.ids.cadetIds[11], staticData.organisationId)
        ).rejects.toThrow("Cadet is not RESIGNED");

        const cadet = await prisma.cadet.findUniqueOrThrow({ where: { id: wrongOrg.ids.cadetIds[11] } });
        expect(cadet.status).toBe(CadetStatus.RESIGNED);
    });

    it('should roll back with the surrounding transaction', async () => {
        await expect(prisma.$transaction(async (client) => {
            await __unsecuredAnonymizeCadet(resignedCadetId, staticData.organisationId, client);
            throw new Error("rollback");
        })).rejects.toThrow("rollback");

        const cadet = await prisma.cadet.findUniqueOrThrow({ where: { id: resignedCadetId } });
        expect(cadet.status).toBe(CadetStatus.RESIGNED);
        expect(cadet.firstname).not.toBe(ANONYMIZED_CADET_NAME);
    });
});
