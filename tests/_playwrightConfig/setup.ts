import { Page, test as setup, APIRequestContext, Browser, BrowserContext } from 'playwright/test';
import { StaticData } from './testData/staticDataLoader';
import { LoginPasswordFormType } from "@/zod/auth";
import { prisma } from "@/lib/db";
import { randomInt } from 'crypto';

setup.use({ storageState: { cookies: [], origins: [] } });
export type authenticatedFixture = { page: Page, staticData: StaticData }

export async function loginWithRetry(request: APIRequestContext, baseURL: string = 'http://localhost:3021', body: LoginPasswordFormType, maxRetries = 3): Promise<void> {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        const response = await request.post(`${baseURL ?? 'http://localhost:3021'}/api/auth/login`, {
            data: JSON.stringify(body),
            headers: { 'content-type': 'application/json' },
        });
        if (response.status() === 200) return;

        const responseText = await response.text();
        if (attempt === maxRetries) {
            throw Error(`Failed to authenticate (status ${response.status()}) after ${maxRetries} attempts, response: ${responseText}`);
        }
      //  console.warn(`Auth attempt ${attempt}/${maxRetries} failed (status ${response.status()}), retrying in ${attempt}s...`);
        await new Promise(r => setTimeout(r, 1000 * attempt));
    }
}

/**
 * Logs a user in from a separate browser context, which the app sees as another device.
 * Use `refreshFromDevice` to check whether that device can still refresh its access token.
 * The context uses its own client IP: refresh failures count against a per-IP rate limit, so
 * tests that expect a rejected refresh must not use up the budget of the shared local IP.
 * The caller must close the returned context.
 */
export async function loginOnSecondDevice(browser: Browser, baseURL: string | undefined, identifier: string, organisationId: string): Promise<BrowserContext> {
    const ipAddress = `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
    const context = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': ipAddress } });
    await loginWithRetry(context.request, baseURL, {
        identifier,
        organisationId,
        password: process.env.TEST_USER_PASSWORD ?? "Test!234" as string,
    });
    return context;
}

/**
 * Marks all sessions of a user as confirmed (#824), so a test can use sensitive actions without the step-up dialog.
 * Call it after the login of the page fixture. The dialog itself is tested in `auth/stepUp.spec.ts`.
 */
export async function confirmStepUp(userId: string): Promise<void> {
    await prisma.session.updateMany({
        where: { userId, valid: true },
        data: { elevatedSessionTill: new Date(Date.now() + 15 * 60 * 1000) },
    });
}

/** Calls the refresh endpoint with the cookies of the given context and returns the HTTP status. */
export async function refreshFromDevice(context: BrowserContext, baseURL: string | undefined): Promise<number> {
    const response = await context.request.post(`${baseURL ?? 'http://localhost:3021'}/api/auth/refresh`);
    return response.status();
}

export const dataFixture = setup.extend<object, { staticData: StaticData }>({
    staticData: [async ({ }, use) => {
        const i = process.env.TEST_PARALLEL_INDEX;
        if (!i) throw new Error("Could not get TEST_PARALLEL_INDEX: " + i);

        const index = Number(i);
        const staticData = new StaticData(index);
        await staticData.resetData();

        await use(staticData);
        if (index >= 0) {
            await staticData.cleanup.removeOrganisation();
        }
    }, { scope: "worker" }],
});

export const adminTest = dataFixture.extend<authenticatedFixture>({
    page: async ({ page, staticData, baseURL }, use) => {
        await loginWithRetry(page.request, baseURL, {
            identifier: 'test4@test.com',
            organisationId: staticData.organisationId,
            password: process.env.TEST_USER_PASSWORD ?? "Test!234" as string,
        });
        await use(page);
    },
});
export const managerTest = dataFixture.extend<authenticatedFixture>({
    page: async ({ page, staticData, baseURL }, use) => {
        await loginWithRetry(page.request, baseURL, {
            identifier: 'test3@test.com',
            organisationId: staticData.organisationId,
            password: process.env.TEST_USER_PASSWORD ?? "Test!234" as string,
        });
        await use(page);
    },
});
export const inspectorTest = dataFixture.extend<authenticatedFixture>({
    page: async ({ page, staticData, baseURL }, use) => {
        await loginWithRetry(page.request, baseURL, {
            identifier: 'test2@test.com',
            organisationId: staticData.organisationId,
            password: process.env.TEST_USER_PASSWORD ?? "Test!234" as string,
        });
        await use(page);
    },
});

export const userTest = dataFixture.extend<authenticatedFixture>({
    page: async ({ page, staticData, baseURL }, use) => {
        await loginWithRetry(page.request, baseURL, {
            identifier: 'test1@test.com',
            organisationId: staticData.organisationId,
            password: process.env.TEST_USER_PASSWORD ?? "Test!234" as string,
        });
        await use(page);
    },
});
