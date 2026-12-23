import { AuthenticationExceptionData } from "@/errors/Authentication";
import dayjs from "@/lib/dayjs";
import { prisma } from "@/lib/db";
import { getIronSession } from "@/lib/ironSession";
import { RefreshRequestHeadersSchema } from "@/zod/auth";
import { cookies, headers } from "next/headers";
import { userAgent } from "next/server";
import { AuthConfig } from "../config";
import { deviceSecretMatches, getDeviceAccountFromCookies, getIPAddress, logSecurityAuditEntry, sha256HashMatches, type UserAgent } from "../helper";
import {
    __unsecuredReissueRefreshToken,
    __unsecuredRotateRefreshToken,
    clearRefreshTokenCookie,
    getDbNow,
    isSerializationFailure,
    issueNewAccessToken,
    IssuedRefreshToken,
    RotationResult,
    setRefreshTokenCookie,
    sha256Hex,
} from "../helper.tokens";
import { LogDebugLevel } from "../LogDebugLevel.enum";
import { createRateLimiter } from "../rateLimiter";
import { escalateSuspectedReuse, handleRefreshTokenReuse, isReuseRevokedReason, SuccessorState } from "./handleReuse";
import { dbRefreshTokenArgs, RefreshContext, RefreshRefusal, RefreshResponse, unauthorized } from "./types";
import { verifyIssuanceGate } from "./verifyRefreshToken";

const ipLimiter = createRateLimiter({
    keyPrefix: "refresh_ip",
    points: 15, // 15 failed attempts allowed
    duration: 60 * 15, // reset after 15 minutes
});

/** Failed refreshes cost points of the IP limit: missing cookie 2, unknown token 5, failed check 1 */
const consumeIpLimiter = async (ipAddress: string, points: number, agent: UserAgent, deviceId?: string) => {
    const logLimitReached = () => logSecurityAuditEntry({
        success: false,
        ipAddress,
        details: "IP limit reached: IP temporarily blocked due to too many failed refresh attempts",
        action: "REFRESH_ACCESS_TOKEN",
        userAgent: agent,
        deviceId,
        debugLevel: LogDebugLevel.WARNING,
    });
    // once per window: afterwards the limit check answers 429 before anything is consumed
    return ipLimiter.consume(ipAddress, points)
        .then(async (limit) => {
            if (limit.remainingPoints <= 0) await logLimitReached();
        })
        .catch(logLimitReached);
}

/**
 * Handles POST /api/auth/refresh: rotates the refresh token and issues a new access token (#494).
 *
 * 1. IP limit (#510) → 429
 * 2. Lookup by sha256(cookie). Unknown → cookies cleared, 401
 * 3. Device check: device cookie matches the token's device, user and device secret (#752). Otherwise 401, nothing revoked
 * 4. Token status: revoked / replaced / expired → 401 (REUSE_SUSPECTED → escalation); active → issuance gate → rotation;
 *    rotated → key retry (re-issue, 409 SUPERSEDED, 401 outside the limits), 409 RETRY inside the grace window or reuse decision
 *
 * Cookie and access token are set only after the commit. A successful refresh is not audit-logged (Session.lastUsedAt only).
 * @returns the HTTP status and message for the client; 409 carries the code RETRY or SUPERSEDED
 */
export const refreshToken = async (): Promise<RefreshResponse> => {
    const headerList = await headers();
    const cookieList = await cookies();
    const agent: UserAgent = userAgent({ headers: headerList });
    const ipAddress = getIPAddress(headerList);
    const requestLog: AuthenticationExceptionData = { ipAddress, userAgent: agent };

    const parsedHeaders = RefreshRequestHeadersSchema.safeParse({
        idempotencyKey: headerList.get("x-idempotency-key"),
        attempt: headerList.get("x-refresh-attempt"),
    });
    if (!parsedHeaders.success) {
        return { status: 400, message: "Invalid refresh request" };
    }
    const { idempotencyKey, attempt } = parsedHeaders.data;

    // ##### 1. IP LIMIT #####
    const limit = await ipLimiter.get(ipAddress);
    if (limit && limit.remainingPoints <= 0) {
        return { status: 429, message: "Too many requests. Try again later." };
    }

    // ##### 2. LOOKUP BY HASH #####
    const cookieValue = cookieList.get(AuthConfig.refreshTokenCookie)?.value;
    if (!cookieValue) {
        await consumeIpLimiter(ipAddress, 2, agent);
        return refuse(requestLog, unauthorized(LogDebugLevel.INFO, "Refresh token cookie is missing"));
    }
    const token = await prisma.refreshToken.findUnique({
        where: { token: sha256Hex(cookieValue) },
        ...dbRefreshTokenArgs,
    });
    if (!token) {
        await consumeIpLimiter(ipAddress, 5, agent);
        clearRefreshTokenCookie(cookieList);
        return refuse(requestLog, unauthorized(LogDebugLevel.INFO, "Refresh token unknown (old cookie)"));
    }
    const logData: AuthenticationExceptionData = {
        ...requestLog,
        userId: token.userId,
        organisationId: token.user.organisationId,
        deviceId: token.deviceId,
    };

    // ##### 3. DEVICE CHECK #####
    // A device is bound to (browser, user): deviceId, userId and device secret must all match. Nothing is revoked:
    // without the matching device cookie the request does not come from the token's browser.
    const { accountCookie } = getDeviceAccountFromCookies({ cookieList });
    const account = accountCookie?.lastUsed;
    if (!account
        || account.deviceId !== token.deviceId
        || account.userId !== token.userId
        || account.organisationId !== token.user.organisationId
        || token.device.userId !== token.userId
        || !token.device.valid
        || !deviceSecretMatches(account.deviceSecret, token.device.secretHash)) {
        await consumeIpLimiter(ipAddress, 1, agent, token.deviceId);
        return refuse(logData, unauthorized(LogDebugLevel.WARNING,
            "Device validation failed: the device cookie does not match the device, user or device secret of the refresh token (stolen cookie?)"
        ));
    }

    const ctx: RefreshContext = {
        token,
        agent,
        ipAddress,
        cookieList,
        logData,
        idempotencyKey,
        attempt,
        now: await getDbNow(),
    };
    try {
        return await handleTokenStatus(ctx, 0);
    } catch (error) {
        if (isSerializationFailure(error)) {
            return refuse(logData, {
                response: { status: 503, message: "Service temporarily unavailable. Try again." },
                debugLevel: LogDebugLevel.WARNING,
                details: "Refresh token transaction still failing after the retry (serialization failure)",
            });
        }
        throw error;
    }
};

// ##### 4. TOKEN STATUS #####
/** `depth` counts re-reads after a concurrent change; a second concurrent change answers 503 (the client retries) */
const handleTokenStatus = async (ctx: RefreshContext, depth: number): Promise<RefreshResponse> => {
    const { token, now } = ctx;

    const status = (token.status == "active" && dayjs(now).isAfter(token.endOfLife)) ? "expired" : token.status;

    switch (status) {
        case "revoked":
            if (token.revokedReason === "REUSE_SUSPECTED") {
                return refuse(ctx.logData, await escalateSuspectedReuse(ctx));
            }
            return refuse(ctx.logData, unauthorized(LogDebugLevel.INFO, `Refresh token has been revoked (${token.revokedReason ?? "no reason recorded"})`));
        case "replaced":
            return refuse(ctx.logData, unauthorized(LogDebugLevel.INFO, "Refresh token was replaced by a key retry (late cookie of a lost response)"));
        case "expired":
            return refuse(ctx.logData, unauthorized(LogDebugLevel.INFO,
                `Refresh token expired (session idle): the token expired ${dayjs(now).diff(token.endOfLife, 'seconds')} seconds ago`
            ));
        case "rotated":
            return handleRotatedToken(ctx, depth);
        case "active":
            return rotate(ctx, depth);
    }
}

const rotate = async (ctx: RefreshContext, depth: number): Promise<RefreshResponse> => {
    const gateRefusal = await verifyIssuanceGate(ctx);
    if (gateRefusal) {
        return refuse(ctx.logData, gateRefusal);
    }

    const result = await __unsecuredRotateRefreshToken({
        token: ctx.token,
        keyHash: ctx.idempotencyKey ? sha256Hex(ctx.idempotencyKey) : null,
        attempt: ctx.attempt,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.agent,
    });
    return handleIssueResult(ctx, result, depth);
}

/** Rotated token: key retry, grace window or reuse decision */
const handleRotatedToken = async (ctx: RefreshContext, depth: number): Promise<RefreshResponse> => {
    const { token, now, idempotencyKey, attempt } = ctx;
    const { graceWindowSeconds, keyRetryWindowSeconds, maxAttemptsPerKey } = AuthConfig.refresh;
    const secondsSinceRotation = dayjs(now).diff(token.usedAt ?? token.issuedAt, "milliseconds") / 1000;
    const keyMatches = !!idempotencyKey && !!token.rotationKeyHash && sha256HashMatches(idempotencyKey, token.rotationKeyHash);

    if (!keyMatches || attempt === null) {
        if (secondsSinceRotation < graceWindowSeconds) {
            return refuse(ctx.logData, {
                response: { status: 409, message: "Refresh already in progress. Retry.", code: "RETRY" },
                debugLevel: LogDebugLevel.INFO,
                details: "Grace window hit: rotated token presented again without its key (parallel refresh)",
            });
        }
        return refuse(ctx.logData, await handleRefreshTokenReuse({ ctx, successor: await findCurrentSuccessor(token.id) }));
    }

    // ##### KEY RETRY #####
    if (token.rotationAttempt !== null && attempt <= token.rotationAttempt) {
        return superseded(ctx);
    }
    const successor = await findCurrentSuccessor(token.id);
    if (!successor || successor.status !== "active" || successor.usedAt) {
        if (successor?.status === "revoked" && successor.revokedReason && !isReuseRevokedReason(successor.revokedReason)) {
            // the session ended (logout, password change, lock, ...) while this client still retried its key:
            // the key proves the request comes from the client that rotated the token, nothing left to revoke
            return refuse(ctx.logData, unauthorized(LogDebugLevel.INFO,
                `Key retry: successor already revoked (${successor.revokedReason}), late key retry after a session end. Nothing revoked, no reuse`
            ));
        }
        return refuse(ctx.logData, await handleRefreshTokenReuse({ ctx, successor }));
    }
    if (secondsSinceRotation > keyRetryWindowSeconds || attempt > maxAttemptsPerKey) {
        return refuse(ctx.logData, unauthorized(LogDebugLevel.INFO,
            `Key retry outside the limits: rotated ${Math.round(secondsSinceRotation)} seconds ago (window ${keyRetryWindowSeconds}), `
            + `attempt ${attempt} (max ${maxAttemptsPerKey}). Nothing revoked`
        ));
    }

    const gateRefusal = await verifyIssuanceGate(ctx);
    if (gateRefusal) {
        return refuse(ctx.logData, gateRefusal);
    }
    const result = await __unsecuredReissueRefreshToken({
        token,
        successorId: successor.id,
        attempt,
        ipAddress: ctx.ipAddress,
    });
    return handleIssueResult(ctx, result, depth);
}

const handleIssueResult = async (ctx: RefreshContext, result: RotationResult, depth: number): Promise<RefreshResponse> => {
    switch (result.outcome) {
        case "issued":
            return finishRefresh(ctx, result);
        case "sessionInvalid":
            return refuse(ctx.logData, unauthorized(LogDebugLevel.INFO, "Session has been revoked (re-read in the rotation transaction)"));
        case "superseded":
            return superseded(ctx);
        case "notActive":
        case "successorChanged": {
            // changed between the read and the transaction: re-read the token and handle it again (it is rotated now)
            const token = depth === 0
                ? await prisma.refreshToken.findUnique({ where: { id: ctx.token.id }, ...dbRefreshTokenArgs })
                : null;
            if (!token) {
                return refuse(ctx.logData, {
                    response: { status: 503, message: "Service temporarily unavailable. Try again." },
                    debugLevel: LogDebugLevel.WARNING,
                    details: "Refresh token changed concurrently more than once during the refresh",
                });
            }
            return handleTokenStatus({ ...ctx, token, now: await getDbNow() }, depth + 1);
        }
    }
}

/** After the commit: refresh cookie, new access token (iron-session) and Session.lastUsedAt. Not audit-logged. */
const finishRefresh = async (ctx: RefreshContext, issued: IssuedRefreshToken): Promise<RefreshResponse> => {
    const { token, cookieList } = ctx;
    setRefreshTokenCookie(cookieList, issued.refreshToken, issued.endOfLife);
    await issueNewAccessToken({
        ironSession: await getIronSession(),
        user: token.user,
        organisation: token.user.organisation,
        sessionId: token.sessionId,
        deviceId: token.deviceId,
    });
    await prisma.session.updateMany({
        where: { id: token.sessionId },
        data: { lastUsedAt: issued.now },
    });
    return { status: 200, message: "Tokens refreshed successfully" };
}

const superseded = (ctx: RefreshContext) => refuse(ctx.logData, {
    response: { status: 409, message: "A later attempt with this key already succeeded.", code: "SUPERSEDED" },
    debugLevel: LogDebugLevel.INFO,
    details: `Late request of an earlier attempt (attempt ${ctx.attempt}, rotation attempt ${ctx.token.rotationAttempt}): superseded, nothing issued or revoked`,
});

/**
 * The successor that a key retry would replace: the token rotated from `tokenId`, skipping successors that were
 * already replaced by an earlier key retry.
 */
const findCurrentSuccessor = async (tokenId: string): Promise<SuccessorState | null> => {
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

/** Writes the audit entry; a 401 also ends the access token (iron-session) of this browser */
const refuse = async (logData: AuthenticationExceptionData, refusal: RefreshRefusal): Promise<RefreshResponse> => {
    await logSecurityAuditEntry({
        ...logData,
        success: false,
        debugLevel: refusal.debugLevel,
        action: "REFRESH_ACCESS_TOKEN",
        details: refusal.details,
    });
    if (refusal.response.status === 401) {
        const session = await getIronSession();
        session.destroy();
    }
    return refusal.response;
}
