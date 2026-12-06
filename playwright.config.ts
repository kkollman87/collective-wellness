import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

const isCI = Boolean(process.env.CI);
const systemChrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync(systemChrome) ? systemChrome : undefined);

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: true,
  workers: isCI ? 2 : 4,
  retries: isCI ? 1 : 0,
  reporter: "list",
  timeout: 30000,
  expect: { timeout: 10000 },
  use: {
    baseURL: "http://127.0.0.1:3000",
    browserName: "chromium",
    launchOptions: executablePath ? { executablePath } : {},
    headless: true,
  },
  webServer: {
    command: isCI
      ? "node ./node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3000"
      : "node ./node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 3000",
    url: "http://127.0.0.1:3000/onboarding",
    reuseExistingServer: !isCI,
    timeout: 120000,
    stdout: "ignore",
    stderr: isCI ? "pipe" : "ignore",
  },
});
