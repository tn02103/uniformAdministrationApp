import { DbTransactionClient } from "@/lib/db";
import { sha256Hash } from "../../shared/crypto";
import { UserAgent } from "../../shared/request";
import { calculateRefreshTokenEOL } from "../../data/sessionLifetime";
import { generateRefreshToken } from "../../data/refreshToken";
import { getDbNow, runSerializableTransaction } from "../../shared/transaction";

export type IssuedRefreshToken = {
    outcome: "issued";
    /** plaintext of the new token: set it as cookie after the commit */
    refreshToken: string;
    endOfLife: Date;
    /** database time of the transaction */
    now: Date;
};
export type RotationResult =
    | IssuedRefreshToken
    /** the token was rotated in between (0 rows): re-read it and handle it as rotated */
    | { outcome: "notActive" }
    /** Session.valid was false when re-read inside the transaction */
    | { outcome: "sessionInvalid" }
    /** re-issue only: the successor is no longer unused */
    | { outcome: "successorChanged" }
    /** re-issue only: a later attempt with the same key already re-issued */
    | { outcome: "superseded" };

/** Thrown inside the transaction to roll it back; turned into the result by `runRotation` */
class RotationRollback extends Error {
    constructor(readonly result: Exclude<RotationResult, IssuedRefreshToken>) {
        super(`refresh token rotation rolled back: ${result.outcome}`);
    }
}

const runRotation = async (fn: (tx: DbTransactionClient) => Promise<IssuedRefreshToken>): Promise<RotationResult> => {
    try {
        return await runSerializableTransaction(fn);
    } catch (error) {
        if (error instanceof RotationRollback) {
            return error.result;
        }
        throw error;
    }
}

type TokenChainData = {
    id: string;
    userId: string;
    deviceId: string;
    sessionId: string;
    tokenFamilyId: string;
};

/**
 * Re-reads Session.valid inside the transaction: a session ended (logout, lockout, password change, …) before this read wins.
 * Those writers run at READ COMMITTED, so Serializable does not cover one that commits after this read: the rotation
 * still commits and its new token stays `active` in an invalid session. That token is harmless: the issuance gate and
 * `genericSAValidator` both require Session.valid.
 */
const createSuccessorToken = async (tx: DbTransactionClient, props: {
    token: TokenChainData;
    rotatedFromTokenId: string;
    ipAddress: string;
    now: Date;
}): Promise<IssuedRefreshToken> => {
    const { token, rotatedFromTokenId, ipAddress, now } = props;
    const session = await tx.session.findUnique({
        where: { id: token.sessionId },
        select: { valid: true, mfaUsed: true, absoluteEOL: true },
    });
    if (!session?.valid) {
        throw new RotationRollback({ outcome: "sessionInvalid" });
    }

    const refreshToken = generateRefreshToken();
    const endOfLife = calculateRefreshTokenEOL(session, now);
    await tx.refreshToken.create({
        data: {
            userId: token.userId,
            deviceId: token.deviceId,
            sessionId: token.sessionId,
            token: sha256Hash(refreshToken),
            endOfLife,
            issuerIpAddress: ipAddress,
            tokenFamilyId: token.tokenFamilyId,
            rotatedFromTokenId,
            status: "active",
        },
    });
    return { outcome: "issued", refreshToken, endOfLife, now };
}

type RotateRefreshTokenProps = {
    token: TokenChainData;
    /** sha256 of the X-Idempotency-Key, null for a request without key */
    keyHash: string | null;
    attempt: number | null;
    ipAddress: string;
    userAgent: UserAgent;
};
/**
 * Rotates an active refresh token in a Serializable transaction (#494):
 * marks it as rotated (guarded by `usedAt IS NULL`), records the idempotency key and attempt,
 * re-reads Session.valid and creates the successor in the same family.
 * Sets no cookie: the caller sets the cookie and the access token after the commit.
 * Rethrows a serialization failure that is still failing after the retries.
 */
export const __unsecuredRotateRefreshToken = (props: RotateRefreshTokenProps): Promise<RotationResult> => {
    const { token, keyHash, attempt, ipAddress, userAgent } = props;
    return runRotation(async (tx) => {
        const now = await getDbNow(tx);
        const { count } = await tx.refreshToken.updateMany({
            where: { id: token.id, status: "active", usedAt: null },
            data: {
                status: "rotated",
                usedAt: now,
                usedIpAddress: ipAddress,
                usedUserAgent: JSON.stringify(userAgent),
                rotationKeyHash: keyHash,
                rotationAttempt: attempt,
            },
        });
        if (count === 0) {
            throw new RotationRollback({ outcome: "notActive" });
        }
        return createSuccessorToken(tx, { token, rotatedFromTokenId: token.id, ipAddress, now });
    });
}

type ReissueRefreshTokenProps = {
    /** the rotated token whose key matched */
    token: TokenChainData;
    /** the current (unused) successor of the rotated token */
    successorId: string;
    attempt: number;
    ipAddress: string;
};
/**
 * Re-issues after a lost response (#494), in the same transaction pattern as the rotation:
 * the unused successor becomes `replaced`, the rotated token records the new attempt and a new token
 * (same family, rotated from the successor) is created.
 * Sets no cookie: the caller sets the cookie and the access token after the commit.
 */
export const __unsecuredReissueRefreshToken = (props: ReissueRefreshTokenProps): Promise<RotationResult> => {
    const { token, successorId, attempt, ipAddress } = props;
    return runRotation(async (tx) => {
        const now = await getDbNow(tx);
        const replaced = await tx.refreshToken.updateMany({
            where: { id: successorId, tokenFamilyId: token.tokenFamilyId, status: "active", usedAt: null },
            data: { status: "replaced" },
        });
        if (replaced.count === 0) {
            throw new RotationRollback({ outcome: "successorChanged" });
        }
        const bumped = await tx.refreshToken.updateMany({
            where: { id: token.id, status: "rotated", rotationAttempt: { lt: attempt } },
            data: { rotationAttempt: attempt },
        });
        if (bumped.count === 0) {
            throw new RotationRollback({ outcome: "superseded" });
        }
        return createSuccessorToken(tx, { token, rotatedFromTokenId: successorId, ipAddress, now });
    });
}
