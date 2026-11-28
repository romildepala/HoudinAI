import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests for Houdin.ai.
 *
 *   npm run test:e2e                         # against https://houdin.ai
 *   BASE_URL=http://localhost:5000 npm run test:e2e
 *
 * All projects run in the locally installed Google Chrome (channel "chrome");
 * the iPhone and Pixel projects emulate those phones' screen, touch and user agent.
 * Tests tagged @ai make real (paid) AI calls and only run in "Desktop Chrome" and "Pixel 7".
 */
const chrome = { browserName: "chromium" as const, channel: "chrome" };

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 45_000,
  expect: { timeout: 8_000 },
  fullyParallel: true,
  workers: 4,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }], ["json", { outputFile: "test-results/results.json" }]],
  use: {
    baseURL: process.env.BASE_URL || "https://houdin.ai",
    trace: "off",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "Desktop Chrome", use: { ...devices["Desktop Chrome"], ...chrome } },
    { name: "iPhone 14", use: { ...devices["iPhone 14"], ...chrome }, grepInvert: /@ai/ },
    { name: "Pixel 7", use: { ...devices["Pixel 7"], ...chrome } },
  ],
});
