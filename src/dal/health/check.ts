import { prisma } from "@/lib/db";

/** Time the database gets to answer before the check fails. Shorter than the probe timeout in the Helm chart. */
export const DATABASE_CHECK_TIMEOUT_MS = 2000;

/**
 * Resolves if the database answers a trivial query within DATABASE_CHECK_TIMEOUT_MS, rejects otherwise.
 * Used by the readiness probe. It needs no session and touches no organisation data.
 *
 * Internal helper: never export it from an index.ts, or it becomes a server action that anyone can call.
 */
export const __unsecuredCheckDatabase = async (): Promise<void> => {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
            () => reject(new Error(`database did not answer within ${DATABASE_CHECK_TIMEOUT_MS} ms`)),
            DATABASE_CHECK_TIMEOUT_MS,
        );
    });
    try {
        await Promise.race([prisma.$queryRaw`SELECT 1`, timeout]);
    } finally {
        clearTimeout(timer);
    }
};
