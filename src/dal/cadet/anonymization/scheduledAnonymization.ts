import { getAnonymizationCutoff } from "@/lib/anonymization";
import { prisma } from "@/lib/db";
import { AnonymizationMode, CadetStatus } from "@/prisma/client";
import { __unsecuredAnonymizeCadet } from "./anonymize";

/** Name of the Postgres advisory lock that keeps two runs of the job from overlapping, across all app instances. */
const JOB_LOCK_NAME = "cron:scheduled-anonymization";
/** Upper bound for one run. The lock is held in a transaction, which Prisma otherwise closes after 5 seconds. */
export const SCHEDULED_ANONYMIZATION_TIMEOUT_MS = 15 * 60 * 1000;

export type ScheduledAnonymizationResult = {
    /** Organisations with anonymizationMode AFTER_DAYS that were checked. */
    organisations: number;
    anonymized: number;
    /** Cadets whose anonymization failed. They are retried by the next run. */
    failedCadets: number;
    /** Organisations whose cadets could not be loaded. */
    failedOrganisations: number;
};

/**
 * Anonymizes all RESIGNED cadets of organisations with anonymizationMode AFTER_DAYS whose exit date
 * (resignation process finishedAt, or resignedAt for direct resignations) is more than anonymizationDelayDays ago.
 *
 * Idempotent: an anonymized cadet is DELETED and no longer matches. Errors are logged per cadet and per
 * organisation without stopping the run. Logs contain ids only, never names.
 *
 * Internal function of the cron route: it has no session and works across all organisations.
 * Never export it from an index.ts, or it becomes a server action that anyone can call.
 *
 * @param now - reference time of the run.
 * @returns the counts of the run, or null if another run holds the lock.
 */
export const __unsecuredRunScheduledAnonymization = (now: Date = new Date()): Promise<ScheduledAnonymizationResult | null> =>
    prisma.$transaction(async (tx) => {
        // Transaction-level lock: released automatically when the transaction ends, even if the run fails.
        const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`
            SELECT pg_try_advisory_xact_lock(hashtext(${JOB_LOCK_NAME})) AS locked`;
        if (!locked) {
            return null;
        }
        // The cadets are anonymized outside of the lock transaction: a failing cadet must not abort it.
        return anonymizeDueCadets(now);
    }, { timeout: SCHEDULED_ANONYMIZATION_TIMEOUT_MS });

const anonymizeDueCadets = async (now: Date): Promise<ScheduledAnonymizationResult> => {
    const configs = await prisma.organisationConfiguration.findMany({
        where: { anonymizationMode: AnonymizationMode.AFTER_DAYS },
        select: { organisationId: true, anonymizationDelayDays: true },
    });

    const result: ScheduledAnonymizationResult = {
        organisations: configs.length,
        anonymized: 0,
        failedCadets: 0,
        failedOrganisations: 0,
    };

    for (const { organisationId, anonymizationDelayDays } of configs) {
        let cadetIds: string[];
        try {
            cadetIds = await getDueCadetIds(organisationId, getAnonymizationCutoff(now, anonymizationDelayDays));
        } catch (error) {
            result.failedOrganisations++;
            console.error(`Scheduled anonymization: could not load cadets of organisation ${organisationId}`, error);
            continue;
        }

        for (const cadetId of cadetIds) {
            try {
                await __unsecuredAnonymizeCadet(cadetId, organisationId);
                result.anonymized++;
            } catch (error) {
                result.failedCadets++;
                console.error(`Scheduled anonymization: could not anonymize cadet ${cadetId} of organisation ${organisationId}`, error);
            }
        }
    }

    return result;
};

const getDueCadetIds = (organisationId: string, cutoff: Date) =>
    prisma.cadet.findMany({
        where: {
            organisationId,
            status: CadetStatus.RESIGNED,
            deletedAt: null,
            OR: [
                { resignationProcess: { is: { finishedAt: { lt: cutoff } } } },
                { resignationProcess: { is: null }, resignedAt: { lt: cutoff } },
            ],
        },
        select: { id: true },
    }).then((cadets) => cadets.map(({ id }) => id));
