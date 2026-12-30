import { expect, Page } from "playwright/test";
import { LoginPage } from "../../_playwrightConfig/pages/login.page";
import { dataFixture as unauthenticatedTest } from "../../_playwrightConfig/setup";

/** Not an app route: answered by page.route with a delayed response that sets a cookie */
const PROBE = "/api/e2e-refresh-probe";
const LAST_SUCCESS_STORAGE_KEY = "uniform-auth-last-refresh";
const PASSWORD = process.env.TEST_USER_PASSWORD ?? "Test!234";

const getCookie = async (page: Page, name: string) => (await page.context().cookies()).find(c => c.name === name);
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

unauthenticatedTest.describe("Client refresh (#494)", () => {
    /**
     * The client aborts a refresh attempt after a timeout and relies on the browser discarding a Set-Cookie that
     * arrives after the abort (scenario 4b). Verified for a request without keepalive: with keepalive, Chromium and
     * Firefox still store the late cookie, which is why the refresh request does not use keepalive.
     */
    unauthenticatedTest("a Set-Cookie that arrives after the fetch was aborted is discarded", async ({ page }) => {
        await page.goto("/robots.txt");
        let releaseResponse: () => void = () => { };
        const responseReleased = new Promise<void>(resolve => { releaseResponse = resolve; });
        await page.route(`**${PROBE}`, async (route) => {
            await responseReleased;
            // the request was aborted by the page: fulfilling may fail, which is fine
            await route.fulfill({ status: 200, headers: { "set-cookie": "abortProbe=late; Path=/" }, body: "{}" }).catch(() => { });
        });

        // same options as the refresh request: POST with an AbortController, no keepalive
        const outcome = await page.evaluate(async (url) => {
            const controller = new AbortController();
            const request = fetch(url, { method: "POST", signal: controller.signal })
                .then(() => "resolved", (error: Error) => error.name);
            setTimeout(() => controller.abort(), 200);
            return request;
        }, PROBE);
        expect(outcome).toBe("AbortError");

        releaseResponse();
        await pause(1000);
        expect(await getCookie(page, "abortProbe")).toBeUndefined();
    });

    unauthenticatedTest("two tabs triggering a refresh at the same time send one request and both stay logged in", async ({ page, staticData }) => {
        // logged in through the UI: the session then has the user agent of this browser (client family check)
        await page.goto("/de/login");
        await new LoginPage(page).submitPassword(staticData.organisationId, "test1@test.com", PASSWORD);
        await expect(page).toHaveURL(/\/de\/app\/cadet/);

        const context = page.context();
        const secondTab = await context.newPage();
        await secondTab.goto("/de/app/cadet");
        await expect(secondTab).toHaveURL(/\/de\/app\/cadet/);

        const statuses: number[] = [];
        context.on("response", (response) => {
            if (response.url().endsWith("/api/auth/refresh")) statuses.push(response.status());
        });

        // make the refresh due and trigger it in both tabs at once
        await page.evaluate((key) => localStorage.removeItem(key), LAST_SUCCESS_STORAGE_KEY);
        await Promise.all([page, secondTab].map(tab => tab.evaluate(() => window.dispatchEvent(new Event("online")))));

        await expect.poll(() => statuses.length).toBeGreaterThan(0);
        await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), LAST_SUCCESS_STORAGE_KEY)).not.toBeNull();
        await pause(1500);
        // the second tab waited for the Web Lock, saw the fresh lastSuccess and skipped
        expect(statuses).toEqual([200]);

        for (const tab of [page, secondTab]) {
            await tab.reload();
            await expect(tab).toHaveURL(/\/de\/app\/cadet/);
        }
        await secondTab.close();
    });
});
