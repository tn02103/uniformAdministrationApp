import dayjs from "@/lib/dayjs";
import { DbTransactionClient, prisma } from "@/lib/db";
import { Prisma, RefreshTokenRevokedReason } from "@/prisma/client";
import { randomUUID } from "crypto";
import { ReadonlyRequestCookies } from "next/dist/server/web/spec-extension/adapters/request-cookies";
import { AuthConfig } from "../shared/config";
import { generateSecret, sha256Hash } from "../shared/crypto";
import { UserAgent } from "../shared/request";

// ########## COOKIE ##########
const refreshCookieOptions = {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/api/auth/refresh',
} as const;

export const getRefreshTokenCookie = (cookieList: ReadonlyRequestCookies): string | undefined =>
    cookieList.get(AuthConfig.refreshTokenCookie)?.value;

/** Call it after the transaction that created the token committed. */
export const setRefreshTokenCookie = (cookieList: ReadonlyRequestCookies, token: string, endOfLife: Date) => {
    cookieList.set(AuthConfig.refreshTokenCookie, token, { ...refreshCookieOptions, expires: endOfLife });
}

export const clearRefreshTokenCookie = (cookieList: ReadonlyRequestCookies) => {
    cookieList.set(AuthConfig.refreshTokenCookie, "", { ...refreshCookieOptions, maxAge: 0 });
}

// ########## LIFETIME ##########
/** Idle timeout of a session in days: depends only on whether the login used a second factor. */
export const getSessionIdleDays = (mfaUsed: boolean): number =>
    mfaUsed ? AuthConfig.session.mfa.idleDays : AuthConfig.session.password.idleDays;

/**
 * End of life of a new refresh token of the session: min(absoluteEOL, now + idle timeout).
 * A session is never extended beyond its absoluteEOL.
 */
export const calculateRefreshTokenEOL = (session: { mfaUsed: boolean; absoluteEOL: Date }, now: Date = new Date()): Date => {
    const idleEOL = dayjs(now).add(getSessionIdleDays(session.mfaUsed), "days");
    return idleEOL.isBefore(session.absoluteEOL) ? idleEOL.toDate() : new Date(session.absoluteEOL);
}

// ########## READ ##########
const dbRefreshTokenArgs = {
    include: {
        // the nested omit keeps the payload type in line with the global omit (GetPayload does not know it)
        user: {
            include: {
                organisation: true
            },
            omit: { password: true },
        },
        // the device secret hash is needed to verify the refresh request
        device: { omit: { secretHash: false } },
        session: true,
    },
    // the token hash is only used in the where clause; explicit, so the payload type matches the global omit
    omit: { token: true },
} satisfies Prisma.RefreshTokenDefaultArgs;
export type DBRefreshToken = Prisma.RefreshTokenGetPayload<typeof dbRefreshTokenArgs>;

/** Finds a token by the plaintext value of the refresh cookie, with its user, device and session. */
export const findRefreshTokenByValue = (value: string): Promise<DBRefreshToken | null> =>
    prisma.refreshToken.findUnique({ where: { token: sha256Hash(value) }, ...dbRefreshTokenArgs });

export const findRefreshTokenById = (id: string): Promise<DBRefreshToken | null> =>
    prisma.refreshToken.findUnique({ where: { id }, ...dbRefreshTokenArgs });

export type SuccessorState = {
    id: string;
    status: "active" | "rotated" | "replaced" | "revoked";
    usedAt: Date | null;
    revokedReason: RefreshTokenRevokedReason | null;
};
/**
 * The successor that a key retry would replace: the token rotated from `tokenId`, skipping successors that were
 * already replaced by an earlier key retry.
 */
export const findCurrentSuccessor = async (tokenId: string): Promise<SuccessorState | null> => {
    let currentId = tokenId;
    for (let i = 0; i <= AuthConfig.refresh.maxAttemptsPerKey; i++) {
        const successor = await prisma.refreshToken.findUnique({
            where: { rotatedFromTokenId: currentId },
            select: { id: true, status: true, usedAt: true, revokedReason: true },
        });
        if (!successor || successor.status !== "replaced") {
            return successor;
        }
        currentId = successor.id;
    }
    return null;
}

// ########## CREATE ##########
type CreateRefreshTokenProps = {
    userId: string;
    deviceId: string;
    sessionId: string;
    ipAddress: string;
    endOfLife: Date;
    /** The token this one follows in its family. Without it the token starts a new family (login). */
    rotatedFrom?: { tokenId: string; tokenFamilyId: string };
}
/**
 * Creates an active refresh token. Only the sha256 hash of the 64 random bytes is stored.
 * @returns the plaintext token: set it as cookie after the transaction committed
 */
export const createRefreshToken = async (tx: DbTransactionClient, props: CreateRefreshTokenProps): Promise<string> => {
    const { userId, deviceId, sessionId, ipAddress, endOfLife, rotatedFrom } = props;
    const token = generateSecret(64);
    await tx.refreshToken.create({
        data: {
            userId,
            deviceId,
            sessionId,
            token: sha256Hash(token),
            endOfLife,
            issuerIpAddress: ipAddress,
            tokenFamilyId: rotatedFrom?.tokenFamilyId ?? randomUUID(),
            rotatedFromTokenId: rotatedFrom?.tokenId,
            status: "active",
        },
    });
    return token;
}

// ########## ROTATE ##########
type MarkRotatedProps = {
    /** sha256 of the X-Idempotency-Key, null for a request without key */
    keyHash: string | null;
    attempt: number | null;
    ipAddress: string;
    userAgent: UserAgent;
    now: Date;
}
/**
 * Marks an active, unused token as rotated and records the idempotency key and attempt.
 * @returns false if the token is not active anymore (rotated or revoked in between)
 */
export const markRefreshTokenRotated = async (tx: DbTransactionClient, tokenId: string, props: MarkRotatedProps): Promise<boolean> => {
    const { keyHash, attempt, ipAddress, userAgent, now } = props;
    const { count } = await tx.refreshToken.updateMany({
        where: { id: tokenId, status: "active", usedAt: null },
        data: {
            status: "rotated",
            usedAt: now,
            usedIpAddress: ipAddress,
            usedUserAgent: JSON.stringify(userAgent),
            rotationKeyHash: keyHash,
            rotationAttempt: attempt,
        },
    });
    return count > 0;
}

/**
 * Key retry: an unused successor, whose response was lost, becomes `replaced`.
 * @returns false if the successor is no longer active and unused
 */
export const replaceUnusedSuccessor = async (tx: DbTransactionClient, successorId: string, tokenFamilyId: string): Promise<boolean> => {
    const { count } = await tx.refreshToken.updateMany({
        where: { id: successorId, tokenFamilyId, status: "active", usedAt: null },
        data: { status: "replaced" },
    });
    return count > 0;
}

/**
 * Key retry: records the new attempt on the rotated token.
 * @returns false if the same or a later attempt is already recorded
 */
export const recordRotationAttempt = async (tx: DbTransactionClient, tokenId: string, attempt: number): Promise<boolean> => {
    const { count } = await tx.refreshToken.updateMany({
        where: { id: tokenId, status: "rotated", rotationAttempt: { lt: attempt } },
        data: { rotationAttempt: attempt },
    });
    return count > 0;
}

// ########## REVOKE ##########
/**
 * Every revocation records why and when (#494). Rows are never deleted here: they keep the history for the reuse
 * detection, deleting is the job of the cleanup (#760).
 */
const revokedData = (reason: RefreshTokenRevokedReason, revokedAt: Date) => ({
    status: "revoked" as const,
    revokedReason: reason,
    revokedAt,
});

/**
 * Revokes the active tokens that match `where`. Rotated and already revoked tokens stay untouched.
 * To end a session use `endSessions`, which calls this function.
 * @returns the number of revoked tokens
 */
export const revokeActiveRefreshTokens = async (
    tx: DbTransactionClient,
    where: Prisma.RefreshTokenWhereInput,
    reason: RefreshTokenRevokedReason,
    now: Date = new Date(),
): Promise<number> => {
    const { count } = await tx.refreshToken.updateMany({
        where: { ...where, status: "active" },
        data: revokedData(reason, now),
    });
    return count;
}

// ########## TOKEN FAMILY / REUSE ##########
/** Revoke reasons that belong to the reuse detection itself; any other reason means the session ended normally */
export const isReuseRevokedReason = (reason: RefreshTokenRevokedReason | null) =>
    reason === "REUSE_SUSPECTED" || reason === "REUSE_DETECTED";

/** Locks the rows of the family until the transaction ends. Waits for a rotation of the family that is still running. */
export const lockTokenFamily = (tx: DbTransactionClient, tokenFamilyId: string) =>
    tx.$queryRaw`SELECT id FROM "authentication"."refresh_token" WHERE "tokenFamilyId" = ${tokenFamilyId} FOR UPDATE`;

/**
 * Revokes every token of the family that is not revoked yet, rotated ones included, and upgrades REUSE_SUSPECTED to
 * REUSE_DETECTED. Lock the family first (`lockTokenFamily`), so only one parallel request gets `true`.
 * @returns true if the family was not flagged as REUSE_DETECTED before
 */
export const markFamilyReuseDetected = async (tx: DbTransactionClient, tokenFamilyId: string, now: Date): Promise<boolean> => {
    const alreadyDetected = await tx.refreshToken.count({
        where: { tokenFamilyId, revokedReason: "REUSE_DETECTED" },
    });
    await tx.refreshToken.updateMany({
        where: { tokenFamilyId, revokedReason: "REUSE_SUSPECTED" },
        data: { revokedReason: "REUSE_DETECTED" },
    });
    await tx.refreshToken.updateMany({
        where: { tokenFamilyId, status: { not: "revoked" } },
        data: revokedData("REUSE_DETECTED", now),
    });
    return alreadyDetected === 0;
}
