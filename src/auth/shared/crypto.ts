import { createHash, randomBytes, timingSafeEqual } from "crypto";

/** Random secret, base64url encoded. 32 bytes (43 chars) by default: device secret, challenge secret. */
export const generateSecret = (bytes: number = 32) => randomBytes(bytes).toString("base64url");

/**
 * sha256 hex hash of a secret value (device secret, challenge secret, email code, refresh token, reset token,
 * idempotency key). Only this hash is stored.
 */
export const sha256Hash = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

/** Timing-safe comparison of a plaintext value with a stored sha256 hex hash. */
export const sha256HashMatches = (value: string, storedHash: string): boolean => {
    const expected = Buffer.from(storedHash, "utf8");
    const actual = Buffer.from(sha256Hash(value), "utf8");
    return expected.length === actual.length && timingSafeEqual(expected, actual);
}
