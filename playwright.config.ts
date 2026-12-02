// End-to-end tests of the site in Chromium (tests/e2e), against a local Gizlet with sample gizlets
// (scripts/dev.sh) on its own port. `pnpm test:e2e`.
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // One local Gizlet for all tests, whose data some tests change.
  workers: 1,
  reporter: process.env.CI ? "list" : "line",
  use: {
    ...devices["Desktop Chrome"],
    locale: "en-US",
    // Far from the Worker's UTC, so a page the browser renders with the visitor's day shows up.
    timezoneId: "Pacific/Kiritimati",
    // Tests that need the service worker allow it; the rest see the network as it is.
    serviceWorkers: "block",
  },
  webServer: {
    command: "bash scripts/dev.sh",
    env: { PORT: "0" },
    wait: { stdout: /Sample gizlets published: (?<playwright_test_base_url>http:\/\/localhost:\d+)\// },
    timeout: 180_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
  },
});
