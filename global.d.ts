import { AuthRole } from "@/lib/AuthRoles";

declare global {
    var __ROLE__: AuthRole | undefined;
    var __ORGANISATION__: string | undefined;
    var __USERNAME__: string | undefined;
    var __USERID__: string | undefined;
    var __SESSIONID__: string | undefined;
}
