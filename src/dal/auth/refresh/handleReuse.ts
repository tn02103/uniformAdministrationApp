import { DbTransactionClient, prisma } from "@/lib/db";
import { sendRefreshTokenReuseConfirmedEmail } from "@/lib/email/refreshTokenReuseConfirmed";
import { revokedTokenData } from "../helper.tokens";
import { LogDebugLevel } from "../LogDebugLeve.enum";
import { RefreshContext, RefreshRefusal, unauthorized } from "./types";

export type SuccessorState = {
    id: string;
    status: "active" | "rotated" | "replaced" | "revoked";
    usedAt: Date | null;
};

type HandleRefreshTokenReuseProps = {
    ctx: RefreshContext;
    /** current successor of the presented rotated token (replaced successors skipped), null if there is none */
    successor: SuccessorState | null;
};
/**
 * Reuse decision (#494) for a rotated token that is presented again outside the grace window, or with its
 * matching key after the successor was no longer unused.
 *
 * - Successor already used for a refresh → REUSE CONFIRMED: every token of the family and the session are revoked
 *   (REUSE_DETECTED), AUDIT CRITICAL, developer email once per family (after the commit, not awaited).
 * - Otherwise → REUSE SUSPECTED: the active tokens of the family and the session are revoked quietly
 *   (REUSE_SUSPECTED), AUDIT WARNING, no email. Covers a lost response, a reload or a browser crash.
 *   Rotated tokens stay rotated: presenting the old token again stays "suspected", only a token revoked as
 *   REUSE_SUSPECTED (the second holder's successor) escalates, see `escalateSuspectedReuse`.
 *
 * No email to the user in either case.
 */
export const handleRefreshTokenReuse = async ({ ctx, successor }: HandleRefreshTokenReuseProps): Promise<RefreshRefusal> => {
    const { token, now } = ctx;
    if (successor?.usedAt) {
        await markFamilyReuseDetected(ctx, "successorUsed");
        return unauthorized(LogDebugLevel.CRITICAL,
            `Refresh token reuse confirmed: rotated token presented, its successor was already used for a refresh at ${successor.usedAt.toISOString()}. `
            + `Token family ${token.tokenFamilyId} and session revoked`
        );
    }

    await prisma.$transaction(async (tx) => {
        await tx.refreshToken.updateMany({
            where: { tokenFamilyId: token.tokenFamilyId, status: "active" },
            data: revokedTokenData("REUSE_SUSPECTED", now),
        });
        await tx.session.updateMany({
            where: { id: token.sessionId, valid: true },
            data: { valid: false },
        });
    });
    return unauthorized(LogDebugLevel.WARNING,
        `Refresh token reuse suspected: rotated token presented, its successor was not used yet (lost response, reload, crash or a racing thief). `
        + `Token family ${token.tokenFamilyId} and session revoked quietly`
    );
}

/**
 * Escalation (#494): a token revoked as REUSE_SUSPECTED is presented, so the second holder of the chain showed up.
 * The family becomes REUSE_DETECTED, AUDIT CRITICAL, developer email once per family.
 */
export const escalateSuspectedReuse = async (ctx: RefreshContext): Promise<RefreshRefusal> => {
    await markFamilyReuseDetected(ctx, "escalation");
    return unauthorized(LogDebugLevel.CRITICAL,
        `Refresh token reuse confirmed (escalation): token of family ${ctx.token.tokenFamilyId} revoked as REUSE_SUSPECTED was presented. `
        + "Token family and session revoked"
    );
}

/**
 * Revokes every token of the family that is not revoked yet and upgrades REUSE_SUSPECTED to REUSE_DETECTED,
 * ends the session and sends the developer email if the family was not flagged as REUSE_DETECTED before.
 * The family rows are locked first, so parallel requests send at most one email.
 */
const markFamilyReuseDetected = async (ctx: RefreshContext, trigger: "successorUsed" | "escalation") => {
    const { token, now } = ctx;
    const newlyDetected = await prisma.$transaction(async (tx) => {
        await lockFamily(tx, token.tokenFamilyId);
        const alreadyDetected = await tx.refreshToken.count({
            where: { tokenFamilyId: token.tokenFamilyId, revokedReason: "REUSE_DETECTED" },
        });
        await tx.refreshToken.updateMany({
            where: { tokenFamilyId: token.tokenFamilyId, revokedReason: "REUSE_SUSPECTED" },
            data: { revokedReason: "REUSE_DETECTED" },
        });
        await tx.refreshToken.updateMany({
            where: { tokenFamilyId: token.tokenFamilyId, status: { not: "revoked" } },
            data: revokedTokenData("REUSE_DETECTED", now),
        });
        await tx.session.updateMany({
            where: { id: token.sessionId, valid: true },
            data: { valid: false },
        });
        return alreadyDetected === 0;
    });

    if (newlyDetected) {
        void sendRefreshTokenReuseConfirmedEmail({
            userId: token.userId,
            tokenFamilyId: token.tokenFamilyId,
            trigger,
            detectedAt: now,
        }).catch((error) => console.error("markFamilyReuseDetected: failed to send the developer email", error));
    }
}

const lockFamily = (tx: DbTransactionClient, tokenFamilyId: string) =>
    tx.$queryRaw`SELECT id FROM "authentication"."refresh_token" WHERE "tokenFamilyId" = ${tokenFamilyId} FOR UPDATE`;
