import { AuthRole } from "@/lib/AuthRoles";
import dayjs from "@/lib/dayjs";
import { DbTransactionClient, prisma } from "@/lib/db";
import { RefreshTokenRevokedReason, Session } from "@/prisma/client";
import { AuthConfig } from "../shared/config";
import { UserAgent } from "../shared/request";
import * as RefreshTokens from "./refreshToken";

// ########## LIFETIME ##########
/**
 * Absolute end of life of a new session, fixed at login (Session.absoluteEOL).
 * Password only: 30 days, password + MFA: 90 days, admins capped at 30 days.
 */
export const calculateAbsoluteEOL = ({ mfaUsed, role, now = new Date() }: {
    mfaUsed: boolean;
    role: AuthRole;
    now?: Date;
}): Date => {
    const { password, mfa, adminMaxAbsoluteDays } = AuthConfig.session;
    let days = mfaUsed ? mfa.absoluteDays : password.absoluteDays;
    if (role >= AuthRole.admin) {
        days = Math.min(days, adminMaxAbsoluteDays);
    }
    return dayjs(now).add(days, "days").toDate();
}

// ########## READ ##########
/** The session if it is valid and belongs to the active user of the organisation, with the user and organisation. */
export const findValid = (sessionId: string, userId: string, organisationId: string) =>
    prisma.session.findFirst({
        where: {
            id: sessionId,
            userId,
            valid: true,
            user: {
                organisationId,
                active: true,
            },
        },
        include: {
            user: {
                include: { organisation: true },
            },
        },
    });

/** Current state of the session inside the transaction. */
export const getState = (tx: DbTransactionClient, sessionId: string) =>
    tx.session.findUnique({
        where: { id: sessionId },
        select: { valid: true, mfaUsed: true, absoluteEOL: true },
    });

// ########## CREATE / UPDATE ##########
type CreateSessionProps = {
    userId: string;
    deviceId: string;
    mfaUsed: boolean;
    absoluteEOL: Date;
    userAgent: UserAgent;
    ipAddress: string;
    now: Date;
    /** set if the login itself counts as a step-up confirmation (#824) */
    elevatedSessionTill: Date | null;
}
/** Creates the session of a login. Its lifetime is fixed at this point (#509). */
export const create = (tx: DbTransactionClient, props: CreateSessionProps): Promise<Session> => {
    const { userId, deviceId, mfaUsed, absoluteEOL, userAgent, ipAddress, now, elevatedSessionTill } = props;
    return tx.session.create({
        data: {
            deviceId,
            userId,
            valid: true,
            mfaUsed,
            absoluteEOL,
            lastUsedAt: now,
            userAgent: JSON.stringify(userAgent),
            lastLoginAt: now,
            lastIpAddress: ipAddress,
            elevatedSessionTill,
        }
    });
}

/**
 * Stores a step-up confirmation (#824) for this session only. Does not touch its lifetime.
 * @throws {Error} If the session was ended in the meantime.
 */
export const elevate = async (tx: DbTransactionClient, sessionId: string, userId: string, elevatedSessionTill: Date): Promise<void> => {
    const { count } = await tx.session.updateMany({
        where: { id: sessionId, userId, valid: true },
        data: { elevatedSessionTill },
    });
    if (count !== 1) {
        throw new Error("Session is no longer valid");
    }
}

export const updateLastUsed = async (sessionId: string, lastUsedAt: Date): Promise<void> => {
    await prisma.session.updateMany({
        where: { id: sessionId },
        data: { lastUsedAt },
    });
}

// ########## END ##########
/** Which sessions to end: one session, all of a user (optionally except one), or those of a user on one device */
export type EndSessionsScope =
    | { sessionId: string }
    | { userId: string; organisationId: string; exceptSessionId?: string }
    | { userId: string; deviceId: string };

const toSessionFilters = (scope: EndSessionsScope) => {
    if ("sessionId" in scope) {
        return { session: { id: scope.sessionId }, refreshToken: { sessionId: scope.sessionId } };
    }
    if ("deviceId" in scope) {
        const { userId, deviceId } = scope;
        return { session: { userId, deviceId }, refreshToken: { userId, deviceId } };
    }
    const { userId, organisationId, exceptSessionId } = scope;
    const ofUser = { userId, user: { organisationId } };
    return {
        session: { ...ofUser, ...(exceptSessionId ? { NOT: { id: exceptSessionId } } : {}) },
        refreshToken: { ...ofUser, ...(exceptSessionId ? { NOT: { sessionId: exceptSessionId } } : {}) },
    };
}

/**
 * Ends sessions AND revokes their active refresh tokens with `reason`: an ended session must never keep an active
 * refresh token. The only way to end a session. The devices stay known.
 * @returns how many sessions and tokens were still valid until now
 */
export const end = async (
    tx: DbTransactionClient,
    scope: EndSessionsScope,
    reason: RefreshTokenRevokedReason,
    now: Date = new Date(),
): Promise<{ sessionCount: number; refreshTokenCount: number }> => {
    const filters = toSessionFilters(scope);
    const refreshTokenCount = await RefreshTokens.revokeActive(tx, filters.refreshToken, reason, now);
    const { count: sessionCount } = await tx.session.updateMany({
        where: { ...filters.session, valid: true },
        data: { valid: false },
    });
    return { sessionCount, refreshTokenCount };
}
