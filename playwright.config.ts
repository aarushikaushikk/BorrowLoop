import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright E2E configuration (#27 CI infrastructure).
 *
 * - Runs against the production build (`next start`), as docs/testing.md §5
 *   requires. Run `npm run build` first.
 * - CI (`CI` is set) uses Playwright's bundled Chromium and a disposable
 *   PostgreSQL container with test-only settings (`.github/workflows/ci.yml`,
 *   job `e2e`). Locally it uses the installed Google Chrome, so no browser
 *   download is needed.
 * - Specs live in e2e/. The full user flow (sign in → list → request →
 *   approve → return) belongs to #28.
 */
const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  // No retries: a flaky test fails the job instead of passing on a rerun.
  retries: 0,
  workers: isCI ? 2 : undefined,
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: "playwright-report" }],
    ["json", { outputFile: "playwright-report/results.json" }],
  ],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], channel: isCI ? undefined : "chrome" },
    },
  ],
  webServer: {
    command: `npm run start -- --port ${PORT}`,
    url: `${baseURL}/sign-in`,
    reuseExistingServer: !isCI,
    timeout: 120_000,
  },
});
