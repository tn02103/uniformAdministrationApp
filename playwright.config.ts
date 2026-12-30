
import { defineConfig, devices } from 'playwright/test';
import { viewports } from './tests/_playwrightConfig/global/helper';
import 'dotenv/config';

/** Port of the server under test. Set E2E_PORT in .env to run several checkouts side by side. */
const port = process.env.E2E_PORT || '3021';
const baseURL = `http://localhost:${port}`;

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
    testDir: './tests/e2e',
    /* Run tests in files in parallel */
    //fullyParallel: true,
    /* Fail the build on CI if you accidentally left test.only in the source code. */
    forbidOnly: !!process.env.CI,
    /* Retry on CI only */
    retries: process.env.CI ? 2 : 2,
    /* Opt out of parallel tests on CI. */
    workers: process.env.CI ? 2 : undefined,
    /* amount of allowed failures */
    maxFailures: process.env.CI ? 5: undefined,
    fullyParallel: process.env.CI ? false : true,
    /* Reporter to use. See https://playwright.dev/docs/test-reporters
     * On CI the tests run in shards: each shard writes a blob report, which the
     * workflow merges into one html + json report afterwards. */
    reporter: process.env.CI
        ? [
            ['dot'],
            ['blob'],
        ]
        : [
            ['dot'],
            ['html'],
            ['json', { outputFile: 'playwright-report/json/report.json' }],
        ],
    /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
    use: {
        /* Base URL to use in actions like `await page.goto('/')`. */
        baseURL,

        /* Collect trace and video when retrying a failed test. See https://playwright.dev/docs/trace-viewer */
        trace: 'on-first-retry',
        screenshot: 'only-on-failure',
        video: 'on-first-retry',
    },
    // globalTeardown: require.resolve('./tests/global-teardown'),

    /* Configure projects for major browsers */
    projects: [
        {
            name: 'chromium',
            use: {
                ...devices['Desktop Chrome'],
                viewport: viewports.xl
            },
        },
        {
            name: 'firefox',
            use: {
                ...devices['Desktop Firefox'],
                viewport: viewports.xl
            },
        },
        /*  {
              name: 'webkit',
              use: {
                  ...devices['Desktop Safari'],
                  viewport: viewports.xxl
              },
          },*/
    ],

    /* Run your local dev server before starting the tests */
    webServer: {
        command: `npx next start -p ${port}`,
        url: `http://127.0.0.1:${port}`,
        // links in emails must point to the server under test
        env: { SITE_URL: baseURL },
        reuseExistingServer: true
    },
});
