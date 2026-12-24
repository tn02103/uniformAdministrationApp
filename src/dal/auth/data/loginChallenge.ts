import dayjs from "@/lib/dayjs";
import { DbTransactionClient, prisma } from "@/lib/db";
import { Prisma } from "@/prisma/client";
import { ReadonlyRequestCookies } from "next/dist/server/web/spec-extension/adapters/request-cookies";
import z from "zod";
import { AuthConfig } from "../shared/config";
import { generateSecret, sha256Hash, sha256HashMatches } from "../shared/crypto";
import { UserAgent } from "../shared/request";

// ########## COOKIE ##########
const ChallengeCookieSchema = z.object({
    id: z.string().uuid(),
    secret: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
export type ChallengeCookie = z.infer<typeof ChallengeCookieSchema>;

/** Parses `<id>.<secret>`. A malformed value returns null. */
export const parseChallengeCookie = (value: string | undefined): ChallengeCookie | null => {
    if (!value) return null;
    const separator = value.indexOf(".");
    if (separator < 0) return null;
    const parsed = ChallengeCookieSchema.safeParse({
        id: value.substring(0, separator),
        secret: value.substring(separator + 1),
    });
    return parsed.success ? parsed.data : null;
}

export const getChallengeCookie = (cookieList: ReadonlyRequestCookies): string | undefined =>
    cookieList.get(AuthConfig.challengeCookie)?.value;

export const setChallengeCookie = (cookieList: ReadonlyRequestCookies, id: string, secret: string) => {
    cookieList.set(AuthConfig.challengeCookie, `${id}.${secret}`, {
        httpOnly: true,
        secure: true,
        sameSite: "strict",
        path: "/",
        maxAge: AuthConfig.loginChallenge.lifetimeMinutes * 60,
    });
}

export const deleteChallengeCookie = (cookieList: ReadonlyRequestCookies) => {
    cookieList.delete(AuthConfig.challengeCookie);
}

// ########## STATE ##########
/** Prisma filter: challenge is neither consumed nor burned (it may be expired or out of attempts) */
const notClosedChallengeWhere = { consumedAt: null, burnedAt: null } satisfies Prisma.LoginChallengeWhereInput;

/** Prisma filter: challenge can still be used for a code attempt */
const openChallengeWhere = (now: Date = new Date()) => ({
    ...notClosedChallengeWhere,
    expiresAt: { gt: now },
    attempts: { lt: AuthConfig.loginChallenge.maxAttempts },
}) satisfies Prisma.LoginChallengeWhereInput;

// ########## READ ##########
const challengeInclude = {
    // the nested omit keeps the payload type in line with the global omit (GetPayload does not know it)
    include: { user: { omit: { password: true } }, organisation: true },
    // needed to verify the challenge secret of the cookie and the email code
    omit: { secretHash: false, codeHash: false },
} satisfies Prisma.LoginChallengeDefaultArgs;
export type LoadedLoginChallenge = Prisma.LoginChallengeGetPayload<typeof challengeInclude>;

/**
 * Finds the challenge of the cookie value and verifies the challenge secret (timing-safe).
 * Its state (expired, consumed, burned, ...) is NOT checked.
 * @returns null if the value is malformed, the challenge is unknown or the secret is wrong
 */
export const findLoginChallengeByCookie = async (cookieValue: string): Promise<LoadedLoginChallenge | null> => {
    const cookie = parseChallengeCookie(cookieValue);
    if (!cookie) return null;
    const challenge = await prisma.loginChallenge.findUnique({
        where: { id: cookie.id },
        ...challengeInclude,
    });
    return challenge && sha256HashMatches(cookie.secret, challenge.secretHash) ? challenge : null;
}

// ########## BURN ##########
/** Update data that burns a challenge: it can never be used again, the email code hash is dropped. */
const burnedChallengeData = () => ({ burnedAt: new Date(), codeHash: null }) satisfies Prisma.LoginChallengeUpdateManyMutationInput;

/** Burns the challenges: they can never be used again. */
export const burnLoginChallenges = async (ids: string[]): Promise<void> => {
    await prisma.loginChallenge.updateMany({
        where: { id: { in: ids }, ...notClosedChallengeWhere },
        data: burnedChallengeData(),
    });
}

/** Burns every challenge of the user that is not closed yet. */
export const burnLoginChallengesOfUser = async (tx: DbTransactionClient, userId: string): Promise<void> => {
    await tx.loginChallenge.updateMany({
        where: { userId, ...notClosedChallengeWhere },
        data: burnedChallengeData(),
    });
}

// ########## CREATE ##########
type CreateLoginChallengeProps = {
    userId: string;
    organisationId: string;
    /** ids of the allowed second factors, see `getLoginMfaMethods` */
    methodIds: string[];
    /** hash of the email code that was sent, null if none was sent */
    codeHash: string | null;
    ipAddress: string;
    userAgent: UserAgent;
}
/**
 * Creates a login challenge. Burns the oldest open challenges of the user, so that there are never more than
 * `maxOpenPerUser` open ones.
 * @returns the challenge id and the plaintext secret for the cookie
 */
export const createLoginChallenge = async (props: CreateLoginChallengeProps): Promise<{ id: string; secret: string }> => {
    const { userId, organisationId, methodIds, codeHash, ipAddress, userAgent } = props;
    const openChallenges = await prisma.loginChallenge.findMany({
        where: { userId, ...openChallengeWhere() },
        orderBy: { createdAt: "asc" },
        select: { id: true },
    });
    const toBurn = openChallenges.slice(0, Math.max(0, openChallenges.length - AuthConfig.loginChallenge.maxOpenPerUser + 1));
    if (toBurn.length > 0) {
        await burnLoginChallenges(toBurn.map(c => c.id));
    }

    const secret = generateSecret();
    const challenge = await prisma.loginChallenge.create({
        data: {
            userId,
            organisationId,
            methods: methodIds,
            secretHash: sha256Hash(secret),
            codeHash,
            expiresAt: dayjs().add(AuthConfig.loginChallenge.lifetimeMinutes, "minutes").toDate(),
            ipAddress,
            userAgent: JSON.stringify(userAgent),
        },
    });
    return { id: challenge.id, secret };
}

// ########## USE ##########
/**
 * Reserves one attempt before the code is checked, so parallel guesses cannot exceed the attempt limit.
 * @returns the number of attempts including this one, null if the challenge is not open anymore
 */
export const reserveAttemptOnLoginChallenge = async (challengeId: string): Promise<number | null> => {
    const reserved = await prisma.loginChallenge.updateManyAndReturn({
        where: { id: challengeId, ...openChallengeWhere() },
        data: { attempts: { increment: 1 } },
        select: { attempts: true },
    });
    return reserved.length === 1 ? reserved[0].attempts : null;
}

/**
 * Consumes the challenge inside the login transaction. The attempt has to be reserved before.
 * @returns false if the challenge was already closed (double submit): roll back the login
 */
export const consumeLoginChallenge = async (tx: DbTransactionClient, challengeId: string): Promise<boolean> => {
    const consumed = await tx.loginChallenge.updateMany({
        where: {
            id: challengeId,
            ...notClosedChallengeWhere,
            expiresAt: { gt: new Date() },
            // the attempt of this request is already counted
            attempts: { lte: AuthConfig.loginChallenge.maxAttempts },
        },
        data: { consumedAt: new Date(), codeHash: null },
    });
    return consumed.count === 1;
}

/**
 * Counts one resend of the email code on the challenge.
 * @returns false if the challenge is not open anymore or `maxResends` is reached
 */
export const countResendOnLoginChallenge = async (challengeId: string): Promise<boolean> => {
    const counted = await prisma.loginChallenge.updateMany({
        where: {
            id: challengeId,
            resendCount: { lt: AuthConfig.loginChallenge.maxResends },
            ...openChallengeWhere(),
        },
        data: { resendCount: { increment: 1 } },
    });
    return counted.count === 1;
}

/** Replaces the email code of an open challenge. The attempts are NOT reset. */
export const setEmailCodeOnLoginChallenge = async (challengeId: string, codeHash: string): Promise<void> => {
    await prisma.loginChallenge.updateMany({
        where: { id: challengeId, ...openChallengeWhere() },
        data: { codeHash },
    });
}
