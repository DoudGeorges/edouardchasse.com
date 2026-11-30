import { defineConfig } from "@playwright/test";

const baseURL = process.env.PLAYWRIGHT_TEST_BASE_URL ?? "http://127.0.0.1:8790";
export default defineConfig({
  testDir: "./tests",
  workers: 2,
  timeout: 60_000,
  expect: { timeout: 12_000 },
  reporter: "list",
  use: {
    baseURL,
    storageState: {
      cookies: [],
      origins: ["https://edouardchasse.com", "http://edouardchasse.com"].map((origin) => ({
        origin,
        localStorage: [{ name: "umami.disabled", value: "1" }],
      })),
    },
    viewport: { width: 1440, height: 900 },
    screenshot: "only-on-failure",
  },
  webServer: process.env.PLAYWRIGHT_TEST_BASE_URL
    ? undefined
    : {
        command:
          "node node_modules/wrangler/bin/wrangler.js dev --local --ip 127.0.0.1 --port 8790 --show-interactive-dev-session=false --no-infer-origin-from-routes",
        url: baseURL,
        reuseExistingServer: true,
        timeout: 60_000,
      },
  projects: [
    {
      name: "chromium",
      testMatch: /portfolio|scene|framing|alignment|poster/,
      use: { browserName: "chromium", channel: "chromium" },
    },
    {
      name: "firefox",
      testMatch: /portfolio|alignment|poster/,
      use: { browserName: "firefox" },
    },
    {
      name: "webkit",
      testMatch: /portfolio|alignment|poster/,
      use: { browserName: "webkit" },
    },
    {
      name: "performance",
      testMatch: /performance/,
      use: { browserName: "chromium", channel: "chromium" },
    },
  ],
});
