import { DbTransactionClient, prisma } from "@/lib/db";
import { RefreshTokenRevokedReason } from "@/prisma/client";

/**
 * Update data that revokes a refresh token. Every revocation records why and when (#494);
 * rows are never deleted here, that is the job of the cleanup (#760).
 */
export const revokedTokenData = (reason: RefreshTokenRevokedReason, revokedAt: Date = new Date()) => ({
    status: "revoked" as const,
    revokedReason: reason,
    revokedAt,
});

/** Ends one session: revokes its active refresh tokens with `reason` and invalidates it. Device and other sessions stay. */
export const __unsecuredEndSession = async (sessionId: string, reason: RefreshTokenRevokedReason, client?: DbTransactionClient) => {
    const run = async (tx: DbTransactionClient) => {
        await tx.refreshToken.updateMany({
            where: { sessionId, status: "active" },
            data: revokedTokenData(reason),
        });
        await tx.session.updateMany({
            where: { id: sessionId, valid: true },
            data: { valid: false },
        });
    };
    return client ? run(client) : prisma.$transaction(run);
}
