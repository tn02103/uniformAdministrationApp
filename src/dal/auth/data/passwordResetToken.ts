import dayjs from "@/lib/dayjs";
import { DbTransactionClient, prisma } from "@/lib/db";
import { generateSecret, sha256Hash } from "../shared/crypto";

/** Finds a reset token by its plaintext value. Used and expired tokens are returned as well. */
export const findPasswordResetToken = (token: string, tx: DbTransactionClient = prisma) =>
    tx.passwordResetToken.findFirst({
        where: { tokenHash: sha256Hash(token) },
    });

type CreatePasswordResetTokenProps = {
    userId: string;
    organisationId: string;
    ipAddress: string;
}
/**
 * Creates a reset token that is valid for one hour and deletes the user's previous unused ones.
 * @returns the plaintext token for the email link: only its hash is stored
 */
export const createPasswordResetToken = async (tx: DbTransactionClient, { userId, organisationId, ipAddress }: CreatePasswordResetTokenProps): Promise<string> => {
    await tx.passwordResetToken.deleteMany({
        where: { userId, usedAt: null },
    });
    const token = generateSecret();
    await tx.passwordResetToken.create({
        data: {
            tokenHash: sha256Hash(token),
            userId,
            organisationId,
            endOfLive: dayjs().add(1, "hour").toDate(),
            ipAddress,
        },
    });
    return token;
}

/**
 * Atomically marks the token as used.
 * @returns false if a concurrent request already used it
 */
export const consumePasswordResetToken = async (tx: DbTransactionClient, id: string): Promise<boolean> => {
    const updated = await tx.passwordResetToken.updateMany({
        where: { id, usedAt: null },
        data: { usedAt: new Date() },
    });
    return updated.count === 1;
}

export const deletePasswordResetToken = async (token: string): Promise<void> => {
    await prisma.passwordResetToken.delete({
        where: { tokenHash: sha256Hash(token) },
    });
}
