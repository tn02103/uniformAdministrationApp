import { AuthConfig } from "@/dal/auth/shared/config";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { randomUUID } from "crypto";
import { sealData } from "iron-session";
import { BrowserContext, expect, Page } from "playwright/test";
import { LoginPage } from "../../_playwrightConfig/pages/login.page";
import { adminTest, dataFixture as unauthenticatedTest } from "../../_playwrightConfig/setup";

const COOKIE_NAME = process.env.IRON_SESSION_COOKIE_NAME as string;

/**
 * Sets a session cookie that still decrypts but points to an organisation that does not exist,
 * like a cookie that outlived a DB reset.
 */
async function setStaleSessionCookie(context: BrowserContext, baseURL: string | undefined, changePasswordOnLogin: boolean) {
    const sealed = await sealData({
        user: {
            id: randomUUID(),
            name: "Stale User",
            username: "stale",
            role: AuthRole.admin,
            acronym: "stale",
            organisationId: randomUUID(),
            changePasswordOnLogin,
        },
        sessionId: randomUUID(),
        deviceId: randomUUID(),
    }, {
        password: process.env.IRON_SESSION_KEY as string,
        ttl: AuthConfig.accessToken.age,
    });

    await context.addCookies([{
        name: COOKIE_NAME,
        value: sealed,
        url: baseURL ?? "http://localhost:3021",
        httpOnly: true,
        sameSite: "Strict",
    }]);
}

async function expectSessionEndedOnLoginPage(page: Page) {
    await expect(page).toHaveURL(/\/de\/login$/);
    await expect(new LoginPage(page).txt_identifier).toBeVisible();
    const cookies = await page.context().cookies();
    expect(cookies.find(c => c.name === COOKIE_NAME)).toBeUndefined();
}

unauthenticatedTest.describe("Stale session cookie (#767)", () => {
    for (const changePasswordOnLogin of [false, true]) {
        unauthenticatedTest(`cookie of a missing organisation ends on the login page without a redirect loop (changePasswordOnLogin: ${changePasswordOnLogin})`, async ({ page, baseURL, staticData }) => {
            // staticData is requested so the login page has organisations to list
            expect(staticData.organisationId).toBeDefined();
            await setStaleSessionCookie(page.context(), baseURL, changePasswordOnLogin);

            // Before the fix this navigation failed with ERR_TOO_MANY_REDIRECTS
            await page.goto("/de/app/cadet");
            await expectSessionEndedOnLoginPage(page);
        });
    }

    unauthenticatedTest("login page shows the login form for a stale cookie instead of redirecting to /app", async ({ page, baseURL, staticData }) => {
        expect(staticData.organisationId).toBeDefined();
        await setStaleSessionCookie(page.context(), baseURL, false);

        await page.goto("/de/login");
        await expect(page).toHaveURL(/\/de\/login$/);
        await expect(new LoginPage(page).txt_identifier).toBeVisible();
    });
});

adminTest.describe("Invalidated DB session (#767)", () => {
    adminTest("a logged-in user whose DB session was invalidated ends on the login page", async ({ page, staticData }) => {
        // The login of the fixture created the newest session of this organisation
        const session = await prisma.session.findFirstOrThrow({
            where: { user: { organisationId: staticData.organisationId } },
            orderBy: { lastLoginAt: "desc" },
        });
        await prisma.session.update({ where: { id: session.id }, data: { valid: false } });

        await page.goto("/de/app/cadet");
        await expectSessionEndedOnLoginPage(page);
    });
});
