import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function openLocalMailLink(request: APIRequestContext, page: Page, address: string, marker: string) {
  let link = "";
  await expect.poll(async () => {
    const response = await request.get("http://127.0.0.1:8025/messages");
    const messages = await response.json() as { to: string; raw: string }[];
    const email = messages.find((item) => item.to === address && item.raw.includes(marker));
    const unfolded = email?.raw.replace(/=\r?\n/g, "").replace(/=3D/g, "=") || "";
    link = unfolded.match(/https?:\/\/[^\s<>"']+/)?.[0] || "";
    if (!link.includes(marker)) link = "";
    return Boolean(link);
  }, { timeout: 15000 }).toBe(true);
  const verification = await page.goto(link);
  expect(verification?.status()).toBeLessThan(400);
}

async function createAndSignIn(page: Page, request: APIRequestContext, address: string) {
  await page.goto("/en/register");
  await page.getByLabel("Name").fill("Test person");
  await page.getByLabel("Email").fill(address);
  await page.getByLabel("Password").fill("A-long-test-password-2026!");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("status")).toBeVisible();
  await openLocalMailLink(request, page, address, "verify-email");
  await page.goto("/en/login");
  await page.getByLabel("Email").fill(address);
  await page.getByLabel("Password").fill("A-long-test-password-2026!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/en\/?$/);
  await expect(page.getByRole("heading", { name: "One step closer to the life you want" })).toBeVisible();
}

test("bilingual entry is accessible", async ({ page }) => {
  await page.goto("/fa/login");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "fa");
  await page.goto("/en/login");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});

test("password recovery changes the password and revokes the old session", async ({ page, request }) => {
  const address = `lifeos-reset-${Date.now().toString(36)}@example.test`;
  await createAndSignIn(page, request, address);
  await page.goto("/en/forgot-password");
  await page.getByLabel("Email").fill(address);
  const resetRequest = page.waitForResponse((response) => response.url().includes("/api/auth/request-password-reset"));
  await page.getByRole("button", { name: "Send link" }).click();
  expect((await resetRequest).status()).toBe(200);
  await expect(page.getByRole("status")).toBeVisible();
  await openLocalMailLink(request, page, address, "reset-password");
  await expect(page).toHaveURL(/\/en\/reset-password/);
  await page.getByLabel("Password").fill("Another-long-test-password-2026!");
  await page.getByRole("button", { name: "Set a new password" }).click();
  await expect(page).toHaveURL(/\/en\/login$/);
  expect((await page.request.get("/api/goals")).status()).toBe(401);
  await page.getByLabel("Email").fill(address);
  await page.getByLabel("Password").fill("Another-long-test-password-2026!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/en\/?$/);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/en\/login$/);
  expect((await page.request.get("/api/goals")).status()).toBe(401);
});

test("goal event reaches the dashboard, theme survives reload, and another account cannot access it", async ({ browser, page, request }) => {
  const suffix = Date.now().toString(36);
  const firstEmail = `lifeos-a-${suffix}@example.test`;
  const secondEmail = `lifeos-b-${suffix}@example.test`;
  await createAndSignIn(page, request, firstEmail);
  const dashboardA11y = await new AxeBuilder({ page }).analyze();
  expect(dashboardA11y.violations).toEqual([]);
  await page.goto("/en/goals/new");
  await page.getByLabel("Goal title").fill("Build a reading habit");
  await page.getByLabel("Short description (optional)").fill("Read every day");
  await page.getByLabel("First actionable step").fill("Read ten pages");
  await page.getByRole("button", { name: "Create goal and task" }).click();
  await expect(page).toHaveURL(/\/en\/?$/);
  await expect(page.getByText("Build a reading habit").first()).toBeVisible();
  await expect.poll(async () => {
    const response = await page.request.get("/api/notifications");
    const data = await response.json() as { items: { title: string }[] };
    return data.items.some((item) => item.title === "Build a reading habit");
  }, { timeout: 20000 }).toBe(true);
  await page.reload();
  await expect(page.locator("#notifications").getByText("Build a reading habit")).toBeVisible();
  const tasksResponse = await page.request.get("/api/tasks");
  const tasks = await tasksResponse.json() as { items: { id: string }[] };
  const taskId = tasks.items[0].id;
  await page.goto("/en/search");
  await page.getByLabel("Search").fill("reading");
  await expect(page.getByText("Build a reading habit")).toBeVisible();
  await page.goto("/en/today");
  await expect(page.getByText("Read ten pages")).toBeVisible();
  await page.goto("/en/settings");
  await page.getByRole("button", { name: "Midnight Blue" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "Midnight Blue" })).toHaveClass(/is-active/);
  await page.getByLabel("Theme name").fill("Quiet blue");
  await page.getByRole("button", { name: "Save theme" }).click();
  await expect(page.getByRole("button", { name: /Quiet blue · Active/ })).toBeVisible({ timeout: 10000 });
  await page.reload();
  await expect(page.getByRole("button", { name: /Quiet blue · Active/ })).toBeVisible();
  await page.getByLabel("Glass quality").selectOption("lite");
  await expect(page.locator(".app-shell")).toHaveAttribute("data-quality", "lite");
  await page.reload();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-quality", "lite");
  await page.getByRole("button", { name: /فارسی RTL/ }).click();
  await expect(page).toHaveURL(/\/fa\/settings$/);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.getByRole("button", { name: /English LTR/ }).click();
  await expect(page).toHaveURL(/\/en\/settings$/);
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  const secondContext = await browser.newContext();
  const secondPage = await secondContext.newPage();
  try {
    await createAndSignIn(secondPage, request, secondEmail);
    const goalsResponse = await secondPage.request.get("/api/goals");
    const goals = await goalsResponse.json() as { items: unknown[] };
    expect(goals.items).toHaveLength(0);
    const forbiddenUpdate = await secondPage.request.patch(`/api/tasks/${taskId}`, {
      headers: { Origin: "http://localhost:3000" }, data: { status: "done", expectedVersion: 1 },
    });
    expect(forbiddenUpdate.status()).toBe(409);
  } finally { await secondContext.close(); }
});
