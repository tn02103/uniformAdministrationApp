import { AuthConfig } from "@/auth/shared/config";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { randomUUID } from "crypto";
import { sealData } from "iron-session";
import { BrowserContext, expect, Page } from "playwright/test";
import { LoginPage } from "../../_playwrightConfig/pages/login.page";
import { MfaSectionComponent } from "../../_playwrightConfig/pages/profile/MfaSection.component";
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

    // Bug: the server action redirected the open page to /api/auth/end-session and the cookies stayed in the browser
    adminTest("an open page ends on the login page with its next server action", async ({ page, staticData }) => {
        await page.goto("/de/app/profile");
        const mfaSection = new MfaSectionComponent(page);
        await mfaSection.btn_addApp.click();
        const dialog = page.getByRole("dialog");
        await dialog.getByRole("textbox").fill("Revoked");

        const visitedUrls: string[] = [];
        page.on("framenavigated", (frame) => visitedUrls.push(frame.url()));
        // same as the logout by an admin: all sessions ended, all refresh tokens revoked
        const where = { user: { organisationId: staticData.organisationId } };
        await prisma.refreshToken.updateMany({ where, data: { status: "revoked" } });
        await prisma.session.updateMany({ where, data: { valid: false } });
        // a background request of the page may notice the ended session first: then the dialog is already gone
        await dialog.locator("button[type=submit]").click({ timeout: 5000 }).catch(() => undefined);

        await expectSessionEndedOnLoginPage(page);
        expect(visitedUrls.filter(url => url.includes("/api/auth/end-session"))).toEqual([]);
    });
});
