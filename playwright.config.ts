import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e", timeout: 60000, retries: 0,
  use: { baseURL: process.env.BETTER_AUTH_URL || "http://localhost:3000", ...devices["Desktop Chrome"], channel: "chrome" },
  webServer: { command: "npm run dev", url: "http://localhost:3000/fa/login", reuseExistingServer: true, timeout: 120000 },
});
