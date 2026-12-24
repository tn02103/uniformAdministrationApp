import { genericSAValidator } from "@/actions/validations";
import { logSecurityAuditEntry } from "@/dal/auth/shared/audit";
import { getClientInfo } from "@/dal/auth/shared/request";
import { endSessions } from "@/dal/auth/data/session";
import { hashPassword, setPassword } from "@/dal/auth/data/user";
import { LogDebugLevel } from "@/dal/auth/shared/LogDebugLevel.enum";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { AdminTriggerPasswordResetInput, AdminTriggerPasswordResetSchema } from "@/zod/user";
import { randomInt } from "crypto";

// Excludes visually ambiguous characters: 0, 1, O, I, l
const TEMP_PASSWORD_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ';

/**
 * Generates a random temporary password (10 chars: XXXX-XXXXXX format).
 * 
 * Excludes visually ambiguous characters to reduce transcription errors.
 * Not cryptographically secure—use only for admin-assigned temporary passwords.
 */
export function generateTempPassword(): string {
    const chars = Array.from({ length: 10 }, () => TEMP_PASSWORD_ALPHABET[randomInt(TEMP_PASSWORD_ALPHABET.length)]);
    return `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
}

/**
 * Admin-triggered password reset for a target user within the caller's organisation.
 *
 * - Requires `AuthRole.admin`.
 * - Org-scopes the target user via `userId` validation.
 * - Generates a temporary password, hashes it (bcrypt, 12 rounds), and stores it.
 * - Sets `changePasswordOnLogin: true` and resets `failedLoginCount` to 0.
 * - Revokes all active refresh tokens and invalidates all valid sessions for the target user.
 * - Logs a security audit entry for the operation.
 *
 * @param data - Validated payload: `id` (target userId).
 * @returns `{ success: true; tempPassword: string }` on success.
 */
export const adminTriggerPasswordReset = (data: AdminTriggerPasswordResetInput) =>
    genericSAValidator(AuthRole.admin, data, AdminTriggerPasswordResetSchema, { userId: data.id })
        .then(async ([user, { id: userId }]) => {
            const { logData } = await getClientInfo();

            const tempPassword = generateTempPassword();
            const passwordHash = await hashPassword(tempPassword);

            try {
                await prisma.$transaction(async (tx) => {
                    await setPassword(tx, {
                        userId,
                        organisationId: user.organisationId,
                        passwordHash,
                        changePasswordOnLogin: true,
                        resetFailedLogins: true,
                    });
                    await endSessions(tx, { userId, organisationId: user.organisationId }, "PASSWORD_RESET");
                });

                await logSecurityAuditEntry({
                    action: "ADMIN_PASSWORD_RESET",
                    success: true,
                    debugLevel: LogDebugLevel.SUCCESS,
                    userId,
                    organisationId: user.organisationId,
                    ...logData,
                    details: `Admin ${user.id} triggered password reset: sessions revoked, temp password set`,
                });

                return { success: true as const, tempPassword };
            } catch (error) {
                await logSecurityAuditEntry({
                    action: "ADMIN_PASSWORD_RESET",
                    success: false,
                    debugLevel: LogDebugLevel.WARNING,
                    userId,
                    organisationId: user.organisationId,
                    ...logData,
                    details: `Admin ${user.id} triggered password reset: unexpected error`,
                });
                throw error;
            }
        });
