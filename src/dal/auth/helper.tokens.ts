import { DbClient, DbTransactionClient, DbUser, prisma } from "@/lib/db";
import { IronSession } from "@/lib/ironSession";
import { Organisation, RefreshTokenRevokedReason } from "@/prisma/client";
import crypto, { createHash } from 'crypto';
import { ReadonlyRequestCookies } from "next/dist/server/web/spec-extension/adapters/request-cookies";
import { AuthConfig } from "./config";
import { calculateRefreshTokenEOL, UserAgent } from "./helper";


export function sha256Hex(s: string): string {
    return createHash('sha256').update(s, 'utf8').digest('hex');
}

// ############## ISSUE Access Token ##################
type IssueNewAccessTokenProps = {
    user: DbUser;
    sessionId: string;
    deviceId: string;
    ironSession: IronSession;
    organisation: Organisation;
}
export const issueNewAccessToken = async (props: IssueNewAccessTokenProps) => {
    const { user, ironSession, organisation, sessionId, deviceId } = props;
    ironSession.user = {
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
        organisationId: organisation.id,
        acronym: organisation.acronym,
        changePasswordOnLogin: user.changePasswordOnLogin,
    };
    ironSession.sessionId = sessionId;
    ironSession.deviceId = deviceId;
    await ironSession.save();
}

// ############## REVOCATION ##################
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

// ############## CREATE REFRESH TOKEN (login) ##################
type CreateLoginRefreshTokenProps = {
    userId: string;
    deviceId: string;
    sessionId: string;
    ipAddress: string;
    endOfLife: Date;
}
/**
 * Creates the refresh token of a new login (new token family) inside the caller's transaction.
 * Revokes the other active tokens of this user on this device (NEW_LOGIN); the caller ends their sessions.
 * Does not set the cookie: the caller sets it with `setRefreshTokenCookie` after the transaction committed.
 * @returns the plaintext refresh token
 */
export const __unsecuredCreateLoginRefreshToken = async (client: DbTransactionClient, props: CreateLoginRefreshTokenProps): Promise<string> => {
    const { userId, deviceId, sessionId, ipAddress, endOfLife } = props;
    await client.refreshToken.updateMany({
        where: {
            deviceId,
            userId,
            status: "active",
        },
        data: revokedTokenData("NEW_LOGIN"),
    });

    const token = generateRefreshToken();
    await client.refreshToken.create({
        data: {
            userId,
            deviceId,
            sessionId,
            token: sha256Hex(token),
            endOfLife,
            issuerIpAddress: ipAddress,
            tokenFamilyId: crypto.randomUUID(),
            status: "active",
        }
    });
    return token;
}

const refreshCookieOptions = {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/api/auth/refresh',
} as const;

export const setRefreshTokenCookie = (cookieList: ReadonlyRequestCookies, token: string, endOfLife: Date) => {
    cookieList.set(AuthConfig.refreshTokenCookie, token, { ...refreshCookieOptions, expires: endOfLife });
}

export const clearRefreshTokenCookie = (cookieList: ReadonlyRequestCookies) => {
    cookieList.set(AuthConfig.refreshTokenCookie, "", { ...refreshCookieOptions, maxAge: 0 });
}

/** 64 random bytes, base64url. Only its sha256 hex hash is stored. */
const generateRefreshToken = () => crypto.randomBytes(64).toString('base64url');

// ############## DATABASE TIME / SERIALIZABLE TRANSACTIONS ##################
/**
 * Current database time. Used for `usedAt` and all refresh window checks, so clock skew between app replicas
 * cannot shift the grace or key-retry windows. Inside a transaction it is the start time of the transaction.
 */
export const getDbNow = async (client: DbClient | DbTransactionClient = prisma): Promise<Date> => {
    // epoch milliseconds: independent of the session time zone and of how the driver parses timestamptz
    const [{ ms }] = await client.$queryRaw<{ ms: number }[]>`SELECT (extract(epoch from now()) * 1000)::float8 AS ms`;
    return new Date(Math.floor(ms));
}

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
export const runSerializableTransaction = async <T>(fn: (tx: DbTransactionClient) => Promise<T>): Promise<T> => {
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

// ############## ROTATION / RE-ISSUE ##################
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
            token: sha256Hex(refreshToken),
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
