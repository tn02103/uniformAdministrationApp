import { DbTransactionClient } from "@/lib/db";
import { randomUUID } from 'crypto';
import { ReadonlyRequestCookies } from "next/dist/server/web/spec-extension/adapters/request-cookies";
import { AuthConfig } from "../shared/config";
import { generateSecret, sha256Hash } from "../shared/crypto";
import { revokedTokenData } from "./revocation";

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
            token: sha256Hash(token),
            endOfLife,
            issuerIpAddress: ipAddress,
            tokenFamilyId: randomUUID(),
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
export const generateRefreshToken = () => generateSecret(64);
