import { DbClient, DbTransactionClient, prisma } from "@/lib/db";
import { AuthConfig } from "../shared/config";

/**
 * Current database time. Used for `usedAt` and all refresh window checks, so clock skew between app replicas
 * cannot shift the grace or key-retry windows. Inside a transaction it is the start time of the transaction.
 */
export const now = async (client: DbClient | DbTransactionClient = prisma): Promise<Date> => {
    // epoch milliseconds: independent of the session time zone and of how the driver parses timestamptz
    const [{ ms }] = await client.$queryRaw<{ ms: number }[]>`SELECT (extract(epoch from now()) * 1000)::float8 AS ms`;
    return new Date(Math.floor(ms));
}

/**
 * Runs `fn` in an interactive transaction with the default isolation level. Workflows open their transactions
 * here and pass `tx` down to the data functions, so only `data/` touches the Prisma client.
 */
export const transaction = <T>(fn: (tx: DbTransactionClient) => Promise<T>, options?: { timeout?: number }): Promise<T> =>
    prisma.$transaction(fn, options);

/** true for a serialization failure of a Serializable transaction (Prisma P2034, Postgres 40001) */
export const isSerializationFailure = (error: unknown): boolean => {
    if (!error || typeof error !== "object") return false;
    if ("code" in error && error.code === "P2034") return true;
    const message = "message" in error && typeof error.message === "string" ? error.message : "";
    return message.includes("40001") || message.includes("could not serialize access");
}

/**
 * Runs `fn` in a Serializable transaction (timeout `AuthConfig.refresh.txTimeoutMs`) and retries it
 * `AuthConfig.refresh.txRetries` times on a serialization failure. A failure after the last retry is rethrown.
 */
export const serializableTransaction = async <T>(fn: (tx: DbTransactionClient) => Promise<T>): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
        try {
            return await prisma.$transaction(fn, {
                isolationLevel: "Serializable",
                timeout: AuthConfig.refresh.txTimeoutMs,
            });
        } catch (error) {
            if (attempt < AuthConfig.refresh.txRetries && isSerializationFailure(error)) {
                continue;
            }
            throw error;
        }
    }
}
