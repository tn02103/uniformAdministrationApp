import { AuthConfig } from "@/dal/auth/shared/config";
import { AuthRole } from "./AuthRoles";
import { IronSession as UntypedIronSession, IronSessionData, SessionOptions, getIronSession as getSession } from "iron-session";
import { cookies } from "next/headers";

const sessionOptions: SessionOptions = {
    password: process.env.IRON_SESSION_KEY as string,
    cookieName: process.env.IRON_SESSION_COOKIE_NAME as string,
    ttl: AuthConfig.accessToken.age,
    cookieOptions: {
        secure: process.env.STAGE !== "DEV",
        httpOnly: true,
        sameSite: "strict"
    }
}

declare module "iron-session" {
    interface IronSessionData {
        user?: IronSessionUser
        sessionId?: string;
        deviceId?: string;
    }
}
export type IronSessionUser = {
    id: string;
    name: string;
    username: string;
    role: AuthRole;
    acronym: string;
    organisationId: string;
    changePasswordOnLogin?: boolean;
}

export type IronSession = UntypedIronSession<IronSessionData>

export const getIronSession = async () => getSession<IronSessionData>(await cookies(), sessionOptions);
