import { prisma, DbTransactionClient } from "@/lib/db";
import { RefreshTokenRevokedReason } from "@/prisma/client";
import { revokedTokenData } from "./tokens/revocation";

/**
 * Ends every session of a user and revokes all of their active refresh tokens.
 * Shared by the user's "log out from all other devices" action, the admin action
 * `adminLogoutUserEverywhere` and admin 2FA resets (#501).
 *
 * The refresh tokens are revoked with `reason` (#494). Already revoked or rotated tokens are left untouched. Both queries are scoped
 * to the user's organisation, so a user id of another organisation changes nothing.
 * Pass a transaction client to run it inside a caller's transaction, and
 * `exceptSessionId` to keep one session (and its refresh tokens) alive.
 */
export const __unsecuredRevokeAllSessions = async (
    userId: string,
    organisationId: string,
    reason: Extract<RefreshTokenRevokedReason, "LOGOUT_OTHER_DEVICES" | "ADMIN_LOGOUT_ALL">,
    client?: DbTransactionClient,
    exceptSessionId?: string,
) => {
    const run = async (tx: DbTransactionClient) => {
        const sessions = await tx.session.updateMany({
            where: {
                userId,
                valid: true,
                user: { organisationId },
                ...(exceptSessionId ? { NOT: { id: exceptSessionId } } : {}),
            },
            data: { valid: false },
        });
        const refreshTokens = await tx.refreshToken.updateMany({
            where: {
                userId,
                status: "active",
                user: { organisationId },
                ...(exceptSessionId ? { NOT: { sessionId: exceptSessionId } } : {}),
            },
            data: revokedTokenData(reason),
        });
        return { sessionCount: sessions.count, refreshTokenCount: refreshTokens.count };
    };

    return client ? run(client) : prisma.$transaction(run);
};
