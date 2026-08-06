import { defineConfig, devices } from '@playwright/test';

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
import dotenv from 'dotenv';
import path from 'path';

// `override: true` is required on Windows: USERNAME is a reserved OS
// environment variable (the logged-in account name) and would otherwise
// take precedence over the value defined in .env.
dotenv.config({ path: path.resolve(__dirname, '.env'), override: true });

// Playwright's own reporters (HTML report, console output) render Date/time values in the
// process's local timezone by default. Setting TZ here — before workers spawn, so they inherit
// it — makes every timestamp Playwright itself produces align with the rich-html reporter's
// explicit America/New_York formatting, instead of the machine's own local timezone.
process.env.TZ = 'America/New_York';

// Tests must run in this order regardless of how Playwright is invoked - each file is its own
// Playwright "project" below, declared in this exact order. Any test file not listed here (e.g.
// a newly added one) simply runs after all of these, via the catch-all project.
const TEST_FILE_ORDER = [
  'login.spec.ts',
  'operation_home.spec.ts',
  'tactics.spec.ts',
  'targetlist.spec.ts',
  'vendor-config.spec.ts',
  'vendor_onboarding_form.spec.ts',
  'data_ingestion.spec.ts',
  'EngagementReport.spec.ts',
  'Error.spec.ts',
  'user.spec.ts',
  'roles-permissions.spec.ts',
  'configuration.spec.ts',
];

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: './tests',

  /* Maximum time one test can run for. */
  timeout: 180_000,

  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,

  /* Retry on CI only */
  retries: 0,

  // One project per file, declared in TEST_FILE_ORDER order. With a single worker and
  // fullyParallel disabled, Playwright runs projects in the order they're declared here -
  // deliberately NOT via `projects[].dependencies`, since a dependency chain skips every
  // downstream project the moment one test fails, which would silently stop the rest of the
  // suite from running (and from getting its own report) just because an earlier file failed.
  // Plain declaration order gives the same deterministic sequencing without that
  // failure-cascading side effect.
  fullyParallel: false,
  workers: 1,

  /* Reporter Configuration */
  reporter: [
    // Console output
    ['list'],

    // Custom narrated HTML report (reports/rich-report/)
    ['./utils/rich-html-reporter.ts'],

    // Playwright's built-in HTML report (trace viewer, screenshots, step-by-step)
    ['html', {
      outputFolder: 'reports/playwright-report',
      open: 'never',
    }],

    // JSON report for email/Monday.com summaries
    ['json', {
      outputFile: 'test-results/results.json',
    }],
  ],

  /* Shared settings for all the projects below. */
  use: {
    /* Base URL to use in actions like `await page.goto('')`. */
    baseURL: process.env.BASE_URL,

    /* Keep the trace for any failed test (no retry required to capture it). */
    trace: 'retain-on-failure',

    /* Capture a screenshot automatically when a test fails. */
    screenshot: 'only-on-failure',

    /* Delay between every browser action (click, fill, etc.) so a headed run (--headed) is easy
     * to follow along with. Has no visible effect in the default headless mode. */
    launchOptions: {
      slowMo: 500,
    },
  },

  /* Configure projects for major browsers */
  projects: [
    ...TEST_FILE_ORDER.map((file) => ({
      name: file,
      testMatch: file,
      use: { ...devices['Desktop Chrome'] },
    })),

    // Any spec file not listed in TEST_FILE_ORDER (e.g. a newly added one) simply runs after
    // all of the above, in whatever order Playwright would otherwise collect it.
    {
      name: 'other-tests',
      testMatch: /.*\.spec\.ts$/,
      testIgnore: TEST_FILE_ORDER,
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
