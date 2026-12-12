const { defineConfig } = require("@playwright/test");

const port = 4185;
const crossBrowser = [
  "submenu-position.spec.ts",
  "floating-widgets.spec.ts",
  "accessibility.spec.ts",
];

module.exports = defineConfig({
  expect: {
    timeout: 7_000,
  },
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    {
      name: "firefox",
      testMatch: crossBrowser,
      use: { browserName: "firefox" },
    },
    {
      name: "webkit",
      testMatch: crossBrowser,
      use: { browserName: "webkit" },
    },
  ],
  fullyParallel: true,
  workers: process.env.CI === "true" ? 1 : 4,
  outputDir: "test-results",
  reporter: process.env.CI === "true" ? "github" : "list",
  testDir: "./e2e",
  timeout: 30_000,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "on-first-retry",
  },
  webServer: {
    command:
      process.env.FIG_E2E_PREBUILT === "1"
        ? "pnpm serve"
        : "pnpm build:e2e && pnpm serve",
    env: {
      PORT: String(port),
    },
    reuseExistingServer: false,
    timeout: 120_000,
    url: `http://127.0.0.1:${port}/`,
  },
});
