import { prisma } from "@/lib/db";
import { Prisma } from "@/prisma/client";

type UserIdentifiers = {
    organisationId: string;
    username: string;
    email: string;
    /** The user that is updated: its own username and email are no conflict */
    ignoreUserId?: string;
};

/** Form error if another user of the organisation (deactivated and deleted ones included) has the username or email, otherwise null. */
export const findIdentifierConflict = async ({ organisationId, username, email, ignoreUserId }: UserIdentifiers) => {
    const notIgnored = ignoreUserId ? { NOT: { id: ignoreUserId } } : {};
    const [usernameExists, emailExists] = await prisma.$transaction([
        prisma.user.findFirst({
            where: { organisationId, username, ...notIgnored },
        }),
        prisma.user.findFirst({
            where: { organisationId, email, ...notIgnored },
        }),
    ]);

    if (usernameExists) {
        return { error: { message: "user.username.duplication", formElement: "username" } };
    }
    if (emailExists) {
        return { error: { message: "user.email.duplication", formElement: "email" } };
    }
    return null;
};

/**
 * For the catch of a user write: a parallel request can take the username or email between the check and the write.
 * Returns the form error if the write failed because of that, otherwise rethrows the error.
 */
export const conflictFromWriteError = async (error: unknown, identifiers: UserIdentifiers) => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const conflict = await findIdentifierConflict(identifiers);
        if (conflict) return conflict;
    }
    throw error;
};
