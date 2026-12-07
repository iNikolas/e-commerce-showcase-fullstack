import { defineConfig, devices } from "@playwright/test";

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
import dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const API_PORT = 4000;
const CLIENT_PORT = 3000;
const EXPIRATION_MS = process.env.E2E_ORDER_EXPIRATION_MS ?? "10000";
const E2E_DATABASE_URL = process.env.E2E_DATABASE_URL;

if (!E2E_DATABASE_URL) {
  throw new Error("Missing E2E_DATABASE_URL in root .env");
}

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: "./tests",
  /* Run tests in files in parallel */
  fullyParallel: false,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  /* Opt out of parallel tests on CI. */
  workers: 1,
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: [["list"], ["html", { open: "never" }]],
  globalSetup: require.resolve("./helpers/worker.setup"),
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Base URL to use in actions like `await page.goto('')`. */
    baseURL: `http://localhost:${CLIENT_PORT}`,
    screenshot: "only-on-failure",

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: "on-first-retry",
  },

  /* Configure projects for major browsers */
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },

    // {
    //   name: "firefox",
    //   use: { ...devices["Desktop Firefox"] },
    // },

    // {
    //   name: "webkit",
    //   use: { ...devices["Desktop Safari"] },
    // },

    /* Test against mobile viewports. */
    // {
    //   name: 'Mobile Chrome',
    //   use: { ...devices['Pixel 5'] },
    // },
    // {
    //   name: 'Mobile Safari',
    //   use: { ...devices['iPhone 12'] },
    // },

    /* Test against branded browsers. */
    // {
    //   name: 'Microsoft Edge',
    //   use: { ...devices['Desktop Edge'], channel: 'msedge' },
    // },
    // {
    //   name: 'Google Chrome',
    //   use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    // },
  ],

  /* Run your local dev server before starting the tests */
  webServer: [
    {
      command: "npm run start:prod",
      cwd: path.resolve(__dirname, "../server"),
      url: `http://localhost:${API_PORT}/api/products`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        ...process.env,
        DATABASE_URL: E2E_DATABASE_URL,
        REDIS_DB: process.env.E2E_REDIS_DB ?? "1",
        PORT: String(API_PORT),
        FRONTEND_URL: `http://localhost:${CLIENT_PORT}`,
        ORDER_EXPIRATION_MS: EXPIRATION_MS,
        SIMULATE_EMAIL_FAILURE_ONCE: "true",
      },
    },
    {
      command: "npm run start",
      cwd: path.resolve(__dirname, "../client"),
      url: `http://localhost:${CLIENT_PORT}`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        ...process.env,
        PORT: String(CLIENT_PORT),
        NEXT_PUBLIC_API_URL: `http://localhost:${API_PORT}/api`,
      },
    },
  ],
});
