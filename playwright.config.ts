import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.LIFEOS_E2E_BASE_URL || process.env.BETTER_AUTH_URL || "http://localhost:3000";
const port = new URL(baseURL).port || "3000";
const serverCommand = process.env.LIFEOS_E2E_USE_BUILD === "1"
  ? `npm run start -- --port ${port}` : `npm run dev -- --port ${port}`;
const qaBrowsers = process.env.LIFEOS_E2E_QA_BROWSERS === "1";

export default defineConfig({
  testDir: "./tests/e2e", timeout: 60000, retries: 0,
  use: { baseURL, ...devices["Desktop Chrome"], ...(qaBrowsers ? { trace: "retain-on-failure" as const } : { channel: "chrome" }) },
  workers: qaBrowsers ? 1 : undefined,
  projects: qaBrowsers ? [
    { name: "desktop-chromium", use: { ...devices["Desktop Chrome"], channel: "chrome" } },
    { name: "mobile-chromium", use: { ...devices["Pixel 7"], channel: "chrome" } },
    { name: "mobile-webkit", use: { ...devices["iPhone 13"] } },
  ] : undefined,
  webServer: { command: serverCommand, url: `${baseURL}/fa/login`, reuseExistingServer: process.env.LIFEOS_E2E_ISOLATED !== "1", timeout: 120000 },
});
