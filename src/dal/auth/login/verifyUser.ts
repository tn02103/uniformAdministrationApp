import { AuthenticationException } from "@/errors/Authentication";
import { prisma } from "@/lib/db";
import { compare } from 'bcrypt';
import { LogDebugLevel } from "../LogDebugLeve.enum";
import { checkMFARequired } from "./checkMFARequired";
import { UserLoginData } from "./device";
import { registerFailedAttempt } from "./registerFailedAttempt";

export type VerifyUserProps = {
    userData: UserLoginData;
    password: string;
}
/**
 * Password step: checks that the user may log in and that the password is correct.
 * Creates nothing: neither device nor session.
 * @returns whether a second factor is required
 * @throws AuthenticationException if the user is deleted / blocked or the password is wrong
 */
export const verifyUser = async ({ userData, password }: VerifyUserProps): Promise<{ mfaRequired: boolean }> => {
    const { user, fingerprint } = userData;
    if (user.recDelete) {
        throw new AuthenticationException("User has been deleted", "AuthenticationFailed", LogDebugLevel.WARNING, userData);
    }

    if (!user.active) {
        throw new AuthenticationException("User is blocked", "User Blocked", LogDebugLevel.WARNING, userData);
    }

    // The hash is loaded only here, so it never travels along in userData (e.g. in exception data)
    const dbUser = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        select: { password: true },
    });
    const isValidPassword = await compare(password, dbUser.password);
    if (!isValidPassword) {
        const { locked } = await registerFailedAttempt(user.id, "password", userData);
        if (locked) {
            throw new AuthenticationException("User is now blocked due to too many failed login attempts", "User Blocked", LogDebugLevel.WARNING, userData);
        }
        throw new AuthenticationException("Failed login attempt: Invalid password", "AuthenticationFailed", LogDebugLevel.INFO, userData);
    }

    const { mfaMethod } = await checkMFARequired({
        userId: user.id,
        riskLevel: fingerprint.riskLevel,
    });
    return { mfaRequired: mfaMethod !== null };
};
