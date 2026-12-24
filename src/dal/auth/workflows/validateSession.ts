import "server-only";

import { IronSessionUser } from "@/lib/ironSession";
import { Organisation } from "@/prisma/client";
import { readAccessToken } from "../data/accessToken";
import { findValidSession } from "../data/session";

export type ValidSessionUser = {
    user: IronSessionUser;
    organisation: Organisation;
};

/**
 * Checks the session cookie against the database. Server Components and the proxy only see
 * the sealed cookie: it can still decrypt while the data it points to is gone (e.g. after a DB reset).
 *
 * The session is valid when:
 * - the cookie holds a user and a sessionId
 * - the DB session exists, is valid and belongs to that user
 * - the user exists in the cookie's organisation and is active
 * - the organisation's acronym still matches the cookie's acronym
 *
 * Internal helper for pages and layouts: NOT exported through a "use server" index.
 * It does not delete the cookie. Callers redirect to `/api/auth/end-session` when it returns null.
 *
 * @returns the session user and the organisation, or null when the session is not valid
 */
export const getValidSessionUser = async (): Promise<ValidSessionUser | null> => {
    const { user, sessionId } = await readAccessToken();
    if (!user || !sessionId) {
        return null;
    }

    const dbSession = await findValidSession(sessionId, user.id, user.organisationId);
    const organisation = dbSession?.user.organisation;
    if (!organisation || organisation.acronym !== user.acronym) {
        return null;
    }

    return { user, organisation };
};
