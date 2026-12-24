import { prisma } from "@/lib/db";
import { sendRefreshTokenReuseConfirmedEmail } from "@/lib/email/refreshTokenReuseConfirmed";
import { lockTokenFamily, markFamilyReuseDetected, revokeActiveRefreshTokens, SuccessorState } from "../../data/refreshToken";
import { endSessions } from "../../data/session";
import { consumeReuseAlertBudget } from "../../shared/limits";
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { RefreshContext, RefreshRefusal, unauthorized } from "./responses";

/**
 * Reuse is confirmed: revokes the whole token family (REUSE_DETECTED), ends the session and sends the developer email if the family was not flagged as REUSE_DETECTED before.
 * The family rows are locked first, so parallel requests send at most one email.
 * The email is also throttled per user and in total (`refresh.reuseAlertThrottle`), so an attacker who triggers
 * many reuse detections cannot flood the developer inbox.
 * @returns a note for the audit details: empty, or "developer email throttled" when the email was suppressed
 */
const confirmReuse = async (ctx: RefreshContext, trigger: "successorUsed" | "escalation"): Promise<string> => {
    const { token, now } = ctx;
    const newlyDetected = await prisma.$transaction(async (tx) => {
        await lockTokenFamily(tx, token.tokenFamilyId);
        const newlyDetected = await markFamilyReuseDetected(tx, token.tokenFamilyId, now);
        await endSessions(tx, { sessionId: token.sessionId }, "REUSE_DETECTED", now);
        return newlyDetected;
    });

    if (!newlyDetected) {
        return "";
    }
    if (!await consumeReuseAlertBudget(token.userId)) {
        return ". Developer email throttled";
    }
    void sendRefreshTokenReuseConfirmedEmail({
        userId: token.userId,
        tokenFamilyId: token.tokenFamilyId,
        trigger,
        detectedAt: now,
    }).catch((error) => console.error("confirmReuse: failed to send the developer email", error));
    return "";
}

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
        const emailNote = await confirmReuse(ctx, "successorUsed");
        return unauthorized(LogDebugLevel.CRITICAL,
            `Refresh token reuse confirmed: rotated token presented, its successor was already used for a refresh at ${successor.usedAt.toISOString()}. `
            + `Token family ${token.tokenFamilyId} and session revoked${emailNote}`
        );
    }

    await prisma.$transaction(async (tx) => {
        // Waits for a rotation of this family that is still running. The update below then runs with a new snapshot
        // (READ COMMITTED) and also revokes the successor that rotation inserted, so its holder escalates later.
        await lockTokenFamily(tx, token.tokenFamilyId);
        await revokeActiveRefreshTokens(tx, { tokenFamilyId: token.tokenFamilyId }, "REUSE_SUSPECTED", now);
        await endSessions(tx, { sessionId: token.sessionId }, "REUSE_SUSPECTED", now);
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
    const emailNote = await confirmReuse(ctx, "escalation");
    return unauthorized(LogDebugLevel.CRITICAL,
        `Refresh token reuse confirmed (escalation): token of family ${ctx.token.tokenFamilyId} revoked as REUSE_SUSPECTED was presented. `
        + `Token family and session revoked${emailNote}`
    );
}
