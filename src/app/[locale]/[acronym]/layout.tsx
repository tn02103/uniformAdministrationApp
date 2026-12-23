import "server-only";

import { getUniformSizelists } from "@/actions/controllers/UniformSizeController";
import GlobalDataProvider from "@/components/globalDataProvider";
import Sidebar from "@/components/navigation/Sidebar";
import { getValidSessionUser } from "@/dal/auth/session/getValidSessionUser";
import { getIronSession } from "@/lib/ironSession";
import { redirect } from "next/navigation";
import { ReactNode } from "react";
import { AuthRole } from "@/lib/AuthRoles";
import { getInspectionState } from "@/dal/inspection/state";
import { getUniformTypeList } from "@/dal/uniform/type/_index";

export const dynamic = "force-dynamic";

const Layout = async ({
    children,
    params
}: {
    children: ReactNode;
    params: Promise<{ locale: string, acronym: string }>
}) => {
    const { locale, acronym } = await params;
    const { user: cookieUser } = await getIronSession();

    // Expired access token: the login page can still use the refresh token, so do not end the session here.
    if (!cookieUser) {
        return redirect('/login');
    }

    // The cookie can outlive its DB data (e.g. after a DB reset). A Server Component cannot
    // delete the cookie, so the end-session route removes it. Redirecting to /login instead
    // would loop: the login page sends a logged-in user back to /app.
    const validSession = await getValidSessionUser();
    if (!validSession) {
        return redirect(`/api/auth/end-session?locale=${locale}`);
    }
    const { user, organisation } = validSession;

    // Valid session, but the URL points to another organisation: the login page sends
    // the user to /app of their own organisation.
    if (user.acronym !== acronym) {
        return redirect('/login');
    }

    const [typeList, sizelists, inspectionState] = await Promise.all([
        getUniformTypeList(),
        getUniformSizelists(),
        (user.role > AuthRole.user) ? getInspectionState() : null,
    ]);

    return (
        <GlobalDataProvider
            userRole={user.role}
            useBeta={organisation.useBeta}
            typeList={typeList}
            sizelists={sizelists}
            inspectionState={inspectionState}
        >
            <div>
                <div className="container-fluid p-0 m-0 p-md-auto">
                    <Sidebar organisation={organisation} username={user.name}>
                        {children}
                    </Sidebar>
                </div>
            </div>
        </GlobalDataProvider>
    )
}

export default Layout;
