import { DbUser } from "@/lib/db";
import { getIronSession } from "@/lib/ironSession";
import { Organisation } from "@/prisma/client";

/*
 * The access token is the sealed iron-session cookie. It is not stored in the database.
 */

/** Content of the access token of this browser. It is NOT checked against the database. */
export const readAccessToken = async () => {
    const { user, sessionId, deviceId } = await getIronSession();
    return { user, sessionId, deviceId };
}

type IssueAccessTokenProps = {
    user: DbUser;
    organisation: Organisation;
    sessionId: string;
    deviceId: string;
}
export const issueAccessToken = async ({ user, organisation, sessionId, deviceId }: IssueAccessTokenProps): Promise<void> => {
    const ironSession = await getIronSession();
    ironSession.user = {
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
        organisationId: organisation.id,
        acronym: organisation.acronym,
        changePasswordOnLogin: user.changePasswordOnLogin,
    };
    ironSession.sessionId = sessionId;
    ironSession.deviceId = deviceId;
    await ironSession.save();
}

/** The user changed the password: the proxy must not redirect to the forced change anymore. */
export const clearPasswordChangeFlag = async (): Promise<void> => {
    const ironSession = await getIronSession();
    if (ironSession.user) {
        ironSession.user.changePasswordOnLogin = false;
        await ironSession.save();
    }
}

export const destroyAccessToken = async (): Promise<void> => {
    (await getIronSession()).destroy();
}
