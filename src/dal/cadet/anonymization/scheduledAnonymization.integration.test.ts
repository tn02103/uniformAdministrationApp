import { prisma } from "@/lib/db";
import { AnonymizationMode, CadetStatus } from "@/prisma/client";
import dayjs from "@/lib/dayjs";
import { StaticData } from "../../../../tests/_playwrightConfig/testData/staticDataLoader";
import { SCHEDULED_ANONYMIZATION_SECOND_ORG_INDEX } from "../../../../vitest/dal-integration-constants";
import { staticData } from "../../../../vitest/setup-dal-integration";
import { ANONYMIZED_CADET_NAME, __unsecuredAnonymizeCadet } from "./anonymize";
import { __unsecuredRunScheduledAnonymization } from "./scheduledAnonymization";

vi.mock("./anonymize", async (importOriginal) => {
    const actual = await importOriginal<typeof import("./anonymize")>();
    return { ...actual, __unsecuredAnonymizeCadet: vi.fn(actual.__unsecuredAnonymizeCadet) };
});

// The job changes a second org, so it gets its own one instead of the shared (read-only) wrong org.
const wrongOrg = new StaticData(SCHEDULED_ANONYMIZATION_SECOND_ORG_INDEX);
const { ids } = staticData;

const delayDays = 30;
/** RESIGNED with a finished resignation process: resignedAt 2023-11-16, process finishedAt 2023-11-20 */
const processCadetId = ids.cadetIds[11];
const processFinishedAt = new Date("2023-11-20T09:45:25.000Z");
/** set to RESIGNED without a process (direct resignation) in beforeEach */
const directCadetId = ids.cadetIds[9];
const directResignedAt = new Date("2024-02-01T10:00:00.000Z");
/** RESIGNING, process not finished */
const resigningCadetId = ids.cadetIds[10];

const daysAfter = (date: Date, days: number) => dayjs(date).add(days, "day").toDate();
const farFuture = new Date("2035-01-01T00:00:00.000Z");

const setConfig = (data: StaticData, anonymizationMode: AnonymizationMode, anonymizationDelayDays = delayDays) =>
    prisma.organisationConfiguration.update({
        where: { organisationId: data.organisationId },
        data: { anonymizationMode, anonymizationDelayDays },
    });

const getCadet = (data: StaticData, cadetId: string) =>
    prisma.cadet.findUniqueOrThrow({ where: { id: cadetId, organisationId: data.organisationId } });

const expectAnonymized = async (data: StaticData, cadetId: string) => {
    const cadet = await getCadet(data, cadetId);
    expect(cadet.status).toBe(CadetStatus.DELETED);
    expect(cadet.firstname).toBe(ANONYMIZED_CADET_NAME);
    expect(cadet.lastname).toBe(ANONYMIZED_CADET_NAME);
    expect(cadet.deletedAt).not.toBeNull();
};
const expectNotAnonymized = async (data: StaticData, cadetId: string) => {
    const cadet = await getCadet(data, cadetId);
    expect(cadet.status).not.toBe(CadetStatus.DELETED);
    expect(cadet.firstname).not.toBe(ANONYMIZED_CADET_NAME);
    expect(cadet.deletedAt).toBeNull();
};

describe("<__unsecuredRunScheduledAnonymization> Integration Tests", () => {
    beforeAll(async () => {
        await wrongOrg.resetData();

        // The job handles every org in the database. Other test files run in parallel and may set
        // their own org to AFTER_DAYS, so the job is restricted to the two orgs of this file.
        const findMany = prisma.organisationConfiguration.findMany.bind(prisma.organisationConfiguration);
        vi.spyOn(prisma.organisationConfiguration, "findMany").mockImplementation(((args: Parameters<typeof findMany>[0]) =>
            findMany({
                ...args,
                where: { ...args?.where, organisationId: { in: [staticData.organisationId, wrongOrg.organisationId] } },
            })) as typeof findMany);
    });
    beforeEach(async () => {
        vi.clearAllMocks();
        await staticData.cleanup.cadet();
        await wrongOrg.cleanup.cadet();
        await setConfig(staticData, AnonymizationMode.AFTER_DAYS);
        await setConfig(wrongOrg, AnonymizationMode.MANUAL);
        await prisma.cadet.update({
            where: { id: directCadetId },
            data: { status: CadetStatus.RESIGNED, resignedAt: directResignedAt },
        });
    });
    afterAll(async () => {
        await staticData.cleanup.cadet();
        await setConfig(staticData, staticData.data.organisationConfiguration.anonymizationMode, staticData.data.organisationConfiguration.anonymizationDelayDays);
        await wrongOrg.cleanup.removeOrganisation();
        vi.restoreAllMocks();
    });

    it("anonymizes a member once the waiting period after the process was finished has passed", async () => {
        const result = await __unsecuredRunScheduledAnonymization(daysAfter(processFinishedAt, delayDays + 1));

        expect(result).not.toBeNull();
        expect(result!.anonymized).toBeGreaterThanOrEqual(1);
        expect(result!.failedCadets).toBe(0);
        await expectAnonymized(staticData, processCadetId);
    });

    it("does not anonymize a member before the waiting period has passed", async () => {
        await __unsecuredRunScheduledAnonymization(daysAfter(processFinishedAt, delayDays - 1));

        await expectNotAnonymized(staticData, processCadetId);
    });

    it("counts the waiting period from the process finish date, not from resignedAt", async () => {
        // resignedAt (start of the process) is 2023-11-16, 4 days before finishedAt
        await __unsecuredRunScheduledAnonymization(daysAfter(processFinishedAt, delayDays - 2));

        await expectNotAnonymized(staticData, processCadetId);
    });

    it("counts the waiting period from resignedAt for direct resignations", async () => {
        await __unsecuredRunScheduledAnonymization(daysAfter(directResignedAt, delayDays - 1));
        await expectNotAnonymized(staticData, directCadetId);

        await __unsecuredRunScheduledAnonymization(daysAfter(directResignedAt, delayDays + 1));
        await expectAnonymized(staticData, directCadetId);
    });

    it("uses the waiting period configured for the organisation", async () => {
        await setConfig(staticData, AnonymizationMode.AFTER_DAYS, 365);

        await __unsecuredRunScheduledAnonymization(daysAfter(processFinishedAt, 364));
        await expectNotAnonymized(staticData, processCadetId);

        await __unsecuredRunScheduledAnonymization(daysAfter(processFinishedAt, 366));
        await expectAnonymized(staticData, processCadetId);
    });

    it("only anonymizes RESIGNED members", async () => {
        await __unsecuredRunScheduledAnonymization(farFuture);

        await expectNotAnonymized(staticData, resigningCadetId);
        await expectNotAnonymized(staticData, ids.cadetIds[0]);
    });

    it.each([AnonymizationMode.MANUAL, AnonymizationMode.IMMEDIATELY])("does not touch organisations with anonymizationMode %s", async (mode) => {
        await setConfig(staticData, mode);

        await __unsecuredRunScheduledAnonymization(farFuture);

        await expectNotAnonymized(staticData, processCadetId);
        await expectNotAnonymized(staticData, directCadetId);
    });

    it("handles every organisation with its own configuration", async () => {
        await __unsecuredRunScheduledAnonymization(farFuture);
        await expectAnonymized(staticData, processCadetId);
        await expectNotAnonymized(wrongOrg, wrongOrg.ids.cadetIds[11]);

        await setConfig(wrongOrg, AnonymizationMode.AFTER_DAYS);
        await __unsecuredRunScheduledAnonymization(farFuture);
        await expectAnonymized(wrongOrg, wrongOrg.ids.cadetIds[11]);
    });

    it("is idempotent", async () => {
        await __unsecuredRunScheduledAnonymization(farFuture);
        const afterFirstRun = await getCadet(staticData, processCadetId);
        vi.mocked(__unsecuredAnonymizeCadet).mockClear();

        const result = await __unsecuredRunScheduledAnonymization(farFuture);

        const afterSecondRun = await getCadet(staticData, processCadetId);
        expect(afterSecondRun.deletedAt).toEqual(afterFirstRun.deletedAt);
        expect(__unsecuredAnonymizeCadet).not.toHaveBeenCalledWith(processCadetId, staticData.organisationId);
        expect(__unsecuredAnonymizeCadet).not.toHaveBeenCalledWith(directCadetId, staticData.organisationId);
        expect(result!.failedCadets).toBe(0);
    });

    it("logs a failing member and continues with the others", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => { });
        const actual = (await vi.importActual<typeof import("./anonymize")>("./anonymize")).__unsecuredAnonymizeCadet;
        vi.mocked(__unsecuredAnonymizeCadet).mockImplementation((cadetId, organisationId, client) =>
            cadetId === processCadetId
                ? Promise.reject(new Error("database error"))
                : actual(cadetId, organisationId, client),
        );

        const result = await __unsecuredRunScheduledAnonymization(farFuture);

        expect(result!.failedCadets).toBe(1);
        await expectNotAnonymized(staticData, processCadetId);
        await expectAnonymized(staticData, directCadetId);
        expect(consoleError).toHaveBeenCalledWith(expect.stringContaining(processCadetId), expect.any(Error));
        vi.mocked(__unsecuredAnonymizeCadet).mockImplementation(actual);
        consoleError.mockRestore();
    });

    it("returns null and anonymizes nobody while another run holds the lock", async () => {
        let release!: () => void;
        const released = new Promise<void>((resolve) => { release = resolve; });
        let lockTaken!: () => void;
        const lockIsTaken = new Promise<void>((resolve) => { lockTaken = resolve; });

        const otherRun = prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('cron:scheduled-anonymization'))`;
            lockTaken();
            await released;
        });
        await lockIsTaken;

        const result = await __unsecuredRunScheduledAnonymization(farFuture);
        release();
        await otherRun;

        expect(result).toBeNull();
        await expectNotAnonymized(staticData, processCadetId);
    });
});
