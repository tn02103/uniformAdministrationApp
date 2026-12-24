import { AuthenticationException } from "@/errors/Authentication";
import { prisma } from "@/lib/db";
import { compare } from 'bcrypt';
import { LogDebugLevel } from "../../shared/LogDebugLevel.enum";
import { toLogData, UserLoginData } from "./device";
import { registerFailedAttempt } from "./registerFailedAttempt";

export type VerifyUserProps = {
    userData: UserLoginData;
    password: string;
}
/**
 * Password step: checks that the user may log in and that the password is correct.
 * Creates nothing: neither device nor session.
 * @throws AuthenticationException if the user is deleted / blocked or the password is wrong
 */
export const verifyUser = async ({ userData, password }: VerifyUserProps): Promise<void> => {
    const { user } = userData;
    const logData = toLogData(userData);
    if (user.recDelete) {
        throw new AuthenticationException("User has been deleted", "AuthenticationFailed", LogDebugLevel.WARNING, logData);
    }

    if (!user.active) {
        throw new AuthenticationException("User is blocked", "User Blocked", LogDebugLevel.WARNING, logData);
    }

    // The hash is loaded only here, so it never travels along in userData (e.g. in exception data)
    const dbUser = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        select: { password: true },
    });
    const isValidPassword = await compare(password, dbUser.password);
    if (!isValidPassword) {
        const { locked } = await registerFailedAttempt(user.id, "password", logData);
        if (locked) {
            throw new AuthenticationException("User is now blocked due to too many failed login attempts", "User Blocked", LogDebugLevel.WARNING, logData);
        }
        throw new AuthenticationException("Failed login attempt: Invalid password", "AuthenticationFailed", LogDebugLevel.INFO, logData);
    }
};
