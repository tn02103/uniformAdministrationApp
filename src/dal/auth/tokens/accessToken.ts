import { DbUser } from "@/lib/db";
import { IronSession } from "@/lib/ironSession";
import { Organisation } from "@/prisma/client";

type IssueNewAccessTokenProps = {
    user: DbUser;
    sessionId: string;
    deviceId: string;
    ironSession: IronSession;
    organisation: Organisation;
}
export const issueNewAccessToken = async (props: IssueNewAccessTokenProps) => {
    const { user, ironSession, organisation, sessionId, deviceId } = props;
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
