import { readFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

async function main() {
  const credentialsPath = process.argv[2];
  if (!credentialsPath) throw new Error("Pass the QA device login.txt path");
  const data = await readFile(credentialsPath, "utf8");
  const url = data.match(/^URL: (.+)$/m)?.[1]?.trim();
  const email = data.match(/^Email: (.+)$/m)?.[1]?.trim();
  const password = data.match(/^Password: (.+)$/m)?.[1]?.trim();
  if (!url || !email || !password) throw new Error("QA_DEVICE_CREDENTIALS_INVALID");
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    const entry = await page.goto(url);
    if (entry?.status() !== 200) throw new Error("QA_DEVICE_ENTRY_UNAVAILABLE");
    await page.locator("#auth-email").fill(email);
    await page.locator("#auth-password").fill(password);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL(/\/fa\/?$/, { timeout: 15000 });
    await page.getByRole("heading", { name: "داشبورد زندگی" }).waitFor({ timeout: 15000 });
    console.log("LAN QA preview login and Persian dashboard passed in desktop Chrome");
  } finally { await browser.close(); }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "QA_DEVICE_SMOKE_FAILED");
  process.exitCode = 1;
});
