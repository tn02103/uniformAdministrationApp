import { userLogout } from "@/dal/auth/workflows/logout";
import { locales } from "@/lib/locales/config";
import { NextRequest, NextResponse } from "next/server";

/**
 * Ends a session whose cookie is no longer backed by the database (stale cookie).
 *
 * Server Components cannot delete cookies, so pages and layouts redirect here when
 * `getValidSessionUser` fails. This route destroys the iron-session, deletes the refresh
 * token cookie (both via `logout`) and redirects to the login page.
 *
 * Query: `locale` (optional, `en` | `de`, defaults to `de`)
 */
export const GET = async (request: NextRequest) => {
    const requestedLocale = request.nextUrl.searchParams.get("locale");
    const locale = requestedLocale && locales.includes(requestedLocale) ? requestedLocale : "de";

    await userLogout();

    return NextResponse.redirect(new URL(`/${locale}/login`, request.url));
};
