import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import type { Locator } from "@playwright/test";
import sharp from "sharp";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { dateMinusDays, localDate } from "../../src/core/time/local-date";
import { themes, themeIds } from "../../src/design/themes";
import { modules } from "../../src/core/modules/registry";

async function chooseOption(page: Page, field: Locator, choice: string | { label: string }) {
  const first = field.first();
  const tag = await first.evaluate((element) => element.tagName);
  const trigger = tag === "SELECT" ? first.locator("..").getByRole("combobox") : first;
  if (tag === "SELECT" && await trigger.count() === 0) {
    await first.selectOption(choice);
    return;
  }
  await trigger.click();
  const options = page.getByRole("listbox").last().getByRole("option");
  if (typeof choice === "string") {
    const values = await options.evaluateAll((elements) => elements.map((element) => element.getAttribute("data-value")));
    const index = values.indexOf(choice);
    expect(index, `Option value ${choice} should exist`).toBeGreaterThanOrEqual(0);
    await options.nth(index).click();
  } else {
    await page.getByRole("listbox").last().getByRole("option", { name: choice.label, exact: true }).click();
  }
}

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
  for (let attempt = 0; attempt < 3; attempt++) {
    const verification = await page.goto(link);
    if (verification && verification.status() < 400) return;
    expect(verification?.status()).toBe(429);
    const seconds = Number(verification?.headers()["x-retry-after"] || 60);
    const delay = Math.min(120000, Math.max(1000, seconds * 1000 + 1000));
    test.setTimeout(test.info().timeout + delay + 10000);
    await page.waitForTimeout(delay);
  }
  throw new Error("VERIFY_EMAIL_RATE_LIMITED");
}

async function submitAuth(page: Page, button: string, path: string) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const pending = page.waitForResponse((response) => response.url().includes(`/api/auth/${path}`));
    await page.getByRole("button", { name: button, exact: true }).click();
    const response = await pending;
    if (response.status() !== 429) {
      expect(response.status()).toBeGreaterThanOrEqual(200);
      expect(response.status()).toBeLessThan(300);
      return;
    }
    const seconds = Number(response.headers()["x-retry-after"] || 10);
    await page.waitForTimeout(Math.min(12000, Math.max(1000, seconds * 1000 + 500)));
  }
  throw new Error(`AUTH_RATE_LIMITED: ${path}`);
}

async function createAndSignIn(page: Page, request: APIRequestContext, address: string) {
  await page.goto("/en/register");
  await page.getByLabel("Name").fill("Test person");
  await page.getByLabel("Email").fill(address);
  await page.getByLabel("Password").fill("A-long-test-password-2026!");
  await submitAuth(page, "Create account", "sign-up/email");
  await expect(page.getByRole("status")).toBeVisible();
  await openLocalMailLink(request, page, address, "verify-email");
  await page.goto("/en/login");
  await page.getByLabel("Email").fill(address);
  await page.getByLabel("Password").fill("A-long-test-password-2026!");
  await submitAuth(page, "Sign in", "sign-in/email");
  await expect(page).toHaveURL(/\/en\/?$/);
  await expect(page.getByRole("heading", { name: "Your dashboard" })).toBeVisible();
}

function samplePdf(withText: boolean, pageCount = 1): Buffer {
  const stream = withText ? "BT /F1 18 Tf 40 340 Td (Hello LifeOS) Tj ET" : "q 0.9 g 10 10 100 100 re f Q";
  const pageIds = Array.from({ length: pageCount }, (_, index) => index + 3);
  const contentId = pageCount + 3;
  const fontId = pageCount + 4;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageCount} >>`,
    ...pageIds.map(() => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`),
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefAt = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return Buffer.from(pdf);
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

test("mobile header and dock stay usable while scrolling in English and Persian", async ({ page, request }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith("mobile-"), "Mobile viewport only");
  test.setTimeout(120000);
  await createAndSignIn(page, request, `lifeos-header-${crypto.randomUUID().slice(0, 8)}@example.test`);

  for (const locale of ["en", "fa"] as const) {
    await page.goto(`/${locale}/tasks`);
    const header = page.locator(".topbar");
    const dock = page.locator(".bottom-nav");
    await expect(header).toBeVisible();
    await expect(dock).toBeVisible();
    await expect(dock.locator(".bottom-link")).toHaveCount(5);
    await expect(dock.locator(`a[href="/${locale}/more"]`)).toHaveAttribute("aria-current", "page");
    const dockBox = await dock.boundingBox();
    expect(dockBox?.x).toBeGreaterThanOrEqual(8);
    expect((dockBox?.x ?? 0) + (dockBox?.width ?? 0)).toBeLessThanOrEqual((page.viewportSize()?.width ?? 390) - 8);
    const initial = await header.boundingBox();
    expect(initial).not.toBeNull();
    const main = await page.locator("#main").boundingBox();
    expect(main?.y).toBeGreaterThanOrEqual((initial?.y ?? 0) + (initial?.height ?? 0) - 1);

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
    const scrolled = await header.boundingBox();
    expect(scrolled).not.toBeNull();
    expect(Math.abs((scrolled?.y ?? 0) - (initial?.y ?? 0))).toBeLessThan(2);
    expect(scrolled?.x).toBeGreaterThanOrEqual(8);
    expect((scrolled?.x ?? 0) + (scrolled?.width ?? 0)).toBeLessThanOrEqual((page.viewportSize()?.width ?? 390) - 8);
    if (testInfo.project.name === "mobile-webkit" && process.env.LIFEOS_QA_SCREENSHOTS_DIR) {
      await mkdir(process.env.LIFEOS_QA_SCREENSHOTS_DIR, { recursive: true });
      await page.screenshot({ path: join(process.env.LIFEOS_QA_SCREENSHOTS_DIR, `fixed-header-${locale}.png`) });
    }
    await header.locator(`a[href="/${locale}/notifications"]`).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/notifications/?$`));
    await dock.locator(`a[href="/${locale}/quick-add"]`).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/quick-add/?$`));
    await expect(dock.locator(`a[href="/${locale}/quick-add"]`)).toHaveAttribute("aria-current", "page");
  }
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/fa/tasks");
  await expect(page.getByRole("button", { name: "افزودن کار" })).toBeVisible();
  const narrowDock = page.locator(".bottom-nav");
  await expect(narrowDock).toBeVisible();
  const narrowBox = await narrowDock.boundingBox();
  expect(narrowBox?.x).toBeGreaterThanOrEqual(6);
  expect((narrowBox?.x ?? 0) + (narrowBox?.width ?? 0)).toBeLessThanOrEqual(314);
  const touchAreas = await narrowDock.locator(".bottom-link").evaluateAll((links) =>
    links.map((link) => ({ width: link.getBoundingClientRect().width, height: link.getBoundingClientRect().height })));
  expect(touchAreas.every((area) => area.width >= 48 && area.height >= 48)).toBe(true);
  if (testInfo.project.name === "mobile-webkit" && process.env.LIFEOS_QA_SCREENSHOTS_DIR)
    await page.screenshot({ path: join(process.env.LIFEOS_QA_SCREENSHOTS_DIR, "dock-narrow-fa.png") });
});

test.describe("action toast requests", () => {
  test.use({ serviceWorkers: "block" });
  test("action toasts describe success, conflict, failure and deletion in both languages", async ({ page, request }, testInfo) => {
    test.setTimeout(120000);
    await createAndSignIn(page, request, `lifeos-toast-${crypto.randomUUID().slice(0, 8)}@example.test`);
    await page.goto("/en/tasks");
    await page.getByLabel("Task title").fill("Toast test task");
    let failureStatus = 409;
    await page.route("**/api/tasks", async (route) => {
      if (route.request().method() === "POST" && failureStatus) {
        await route.fulfill({ status: failureStatus, contentType: "application/json", body: '{"error":"TEST_FAILURE"}' });
      } else await route.continue();
    });

    await page.getByRole("button", { name: "Add task" }).click();
    await expect(page.locator('.life-toast[data-kind="warning"]')).toContainText("Could not save task.");
    failureStatus = 500;
    await expect(page.getByRole("button", { name: "Add task" })).toBeEnabled();
    await page.getByRole("button", { name: "Add task" }).click();
    await expect(page.locator('.life-toast[data-kind="error"]')).toContainText("Could not save task.");
    failureStatus = 0;
    await expect(page.getByRole("button", { name: "Add task" })).toBeEnabled();
    await page.getByRole("button", { name: "Add task" }).click();
    await expect(page.locator('.life-toast[data-kind="success"]')).toContainText("Task saved.");
    if (testInfo.project.name === "mobile-webkit") await expect(page.locator(".life-toast")).toHaveCount(1);
    await expect(page.getByRole("link", { name: "Toast test task" })).toBeVisible();
    if (process.env.LIFEOS_QA_SCREENSHOTS_DIR) {
      await mkdir(process.env.LIFEOS_QA_SCREENSHOTS_DIR, { recursive: true });
      await page.screenshot({ path: join(process.env.LIFEOS_QA_SCREENSHOTS_DIR, `toast-${testInfo.project.name}.png`) });
    }

    await page.getByRole("link", { name: "Toast test task" }).click();
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.locator('.life-toast[data-kind="success"]').filter({ hasText: "Task deleted." })).toBeVisible();
    await expect(page).toHaveURL(/\/en\/tasks\/?$/);

    await page.goto("/fa/tasks");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await page.getByLabel("عنوان کار").fill("کار آزمایشی");
    await page.getByRole("button", { name: "افزودن کار" }).click();
    await expect(page.locator('.life-toast[data-kind="success"]')).toContainText("کار ثبت شد.");
  });
});

test("installed mobile PWA shows its launch screen and then opens home", async ({ page, request }, testInfo) => {
  test.skip(testInfo.project.name === "desktop-chromium", "Mobile installed-app launch only");
  await createAndSignIn(page, request, `lifeos-pwa-${crypto.randomUUID().slice(0, 8)}@example.test`);
  await expect(page.locator(".pwa-launch-screen")).toBeHidden();
  const manifestResponse = await request.get("/manifest.webmanifest");
  expect(manifestResponse.status()).toBe(200);
  const manifest = await manifestResponse.json() as { id: string; start_url: string; icons: { src: string }[] };
  expect(manifest.id).toBe("/");
  expect(manifest.start_url).toBe("/");
  expect(manifest.icons.some((icon) => icon.src === "/pwa/icon-512.png")).toBe(true);
  expect((await request.get("/pwa/startup-iphone13.png")).status()).toBe(200);
  await page.context().addInitScript(() => {
    Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const splash = page.locator(".pwa-launch-screen");
  await expect(splash).toBeVisible({ timeout: 5000 });
  await expect(splash).toContainText("Getting your day ready");
  if (testInfo.project.name === "mobile-webkit" && process.env.LIFEOS_QA_SCREENSHOTS_DIR) {
    await mkdir(process.env.LIFEOS_QA_SCREENSHOTS_DIR, { recursive: true });
    await page.screenshot({ path: join(process.env.LIFEOS_QA_SCREENSHOTS_DIR, "mobile-webkit-pwa-launch.png") });
  }
  await expect(splash).toBeHidden({ timeout: 10000 });
  await expect(page).toHaveURL(/\/en\/?$/);
  await expect(page.getByRole("heading", { name: "Your dashboard" })).toBeVisible();
  await expect(page.locator('link[rel="icon"][href="/icon.svg"]')).toHaveCount(1);
  await expect(page.locator('link[rel="apple-touch-startup-image"]')).toHaveAttribute("href", "/pwa/startup-iphone13.png");
  await expect(page.locator('link[rel="apple-touch-startup-image"]')).toHaveAttribute("media", /device-width: 390px/);
  await page.goto("/fa", { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(splash).toBeVisible({ timeout: 5000 });
  await expect(splash).toContainText("فضای تو · ریتم تو");
  await expect(splash).toContainText("روزت داره آماده می‌شه");
  if (testInfo.project.name === "mobile-webkit" && process.env.LIFEOS_QA_SCREENSHOTS_DIR) {
    await page.screenshot({ path: join(process.env.LIFEOS_QA_SCREENSHOTS_DIR, "mobile-webkit-pwa-launch-fa.png") });
  }
  await expect(splash).toBeHidden({ timeout: 10000 });
  await expect(page).toHaveURL(/\/fa\/?$/);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/fa", { waitUntil: "domcontentloaded" });
  await expect(splash).toBeVisible({ timeout: 5000 });
  if (testInfo.project.name === "mobile-webkit" && process.env.LIFEOS_QA_SCREENSHOTS_DIR) {
    await page.screenshot({ path: join(process.env.LIFEOS_QA_SCREENSHOTS_DIR, "mobile-webkit-pwa-launch-landscape.png") });
  }
  await expect(splash).toBeHidden({ timeout: 10000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.context().clearCookies();
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(splash).toBeVisible({ timeout: 5000 });
  await expect(splash).toBeHidden({ timeout: 10000 });
  await expect(page).toHaveURL(/\/fa\/login\/?$/);
  await expect(page.locator(".auth-main")).toBeVisible();
});

test("incorrect login credentials show an error beside the password field", async ({ page, request }) => {
  const address = `lifeos-login-error-${crypto.randomUUID().slice(0, 8)}@example.test`;
  await createAndSignIn(page, request, address);
  await page.context().clearCookies();
  await page.goto("/en/login");
  await page.getByLabel("Email").fill(address);
  await page.getByLabel("Password").fill("Incorrect-password-2026!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator("#auth-password-error")).toHaveText("Email or password is incorrect.");
  await page.getByLabel("Password").fill("A-long-test-password-2026!");
  await expect(page.locator("#auth-password-error")).toHaveCount(0);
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

test("goal event reaches the dashboard, theme survives reload, and another account cannot access it", async ({ browser, page, request, baseURL }) => {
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
  await expect(page.getByRole("heading", { name: "Your dashboard" })).toBeVisible();
  await page.goto("/en/goals");
  await expect(page.getByText("Build a reading habit").first()).toBeVisible();
  await expect.poll(async () => {
    const response = await page.request.get("/api/notifications");
    const data = await response.json() as { items: { title: string }[] };
    return data.items.some((item) => item.title === "Build a reading habit");
  }, { timeout: 20000 }).toBe(true);
  await page.goto("/en/notifications");
  await expect(page.getByText("Build a reading habit").first()).toBeVisible();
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
  await expect(page.getByRole("button", { name: "Midnight Blue" })).toHaveClass(/is-active/);
  await page.reload();
  await expect(page.getByRole("button", { name: "Midnight Blue" })).toHaveClass(/is-active/);
  await page.getByLabel("Theme name").fill("Quiet blue");
  await page.getByRole("button", { name: "Save theme" }).click();
  await expect(page.getByRole("button", { name: /Quiet blue · Active/ })).toBeVisible({ timeout: 10000 });
  await page.reload();
  await expect(page.getByRole("button", { name: /Quiet blue · Active/ })).toBeVisible();
  await chooseOption(page, page.getByLabel("Glass quality"), "lite");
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
    const searchResponse = await secondPage.request.get("/api/search?q=reading");
    expect(searchResponse.status()).toBe(200);
    const search = await searchResponse.json() as { count: number; items: unknown[] };
    expect(search.count).toBe(0);
    expect(search.items).toHaveLength(0);
    const forbiddenUpdate = await secondPage.request.patch(`/api/tasks/${taskId}`, {
      headers: { Origin: baseURL || "http://localhost:3000" }, data: { status: "done", expectedVersion: 1 },
    });
    expect(forbiddenUpdate.status()).toBe(404);
  } finally { await secondContext.close(); }
});

test("applied goal steps can move without duplicate tasks and reopened work corrects progress", async ({ page, request, baseURL }) => {
  const address = `lifeos-plan-${Date.now().toString(36)}@example.test`;
  const headers = { Origin: baseURL || "http://localhost:3000" };
  await createAndSignIn(page, request, address);
  const created = await page.request.post("/api/goals", { headers, data: { title: "Read two chapters",
    description: "", taskTitle: "Start reading", operationId: crypto.randomUUID() } });
  expect(created.status()).toBe(201);
  const { goalId } = await created.json() as { goalId: string };
  const bounded = await page.request.patch(`/api/goals/${goalId}`, { headers, data: {
    startDate: "2026-12-10", endDate: "2026-12-31", expectedVersion: 1,
    operationId: crypto.randomUUID(),
  } });
  expect(bounded.status()).toBe(200);
  await page.goto(`/en/goals/${goalId}`);
  const plan = page.locator("section").filter({ has: page.getByRole("heading", { name: "Turn goal into steps" }) });
  await plan.getByLabel("From").fill("2026-12-10");
  await plan.getByLabel("Through").fill("2026-12-17");
  await plan.getByLabel("Base step title").fill("Read ten pages");
  await plan.getByRole("button", { name: "Preview" }).click();
  await expect(plan.locator(".item-list input")).toHaveCount(2);
  await plan.locator(".item-list input").first().fill("Read chapter one");
  await plan.getByRole("button", { name: "Apply steps" }).click();
  await expect(plan.locator(".plan-step-row")).toHaveCount(2);
  const initial = await (await page.request.get(`/api/goals/${goalId}/plan`)).json() as {
    items: { id: string; title: string; dueDate: string; status: string; version: number }[] };
  const first = initial.items.find((item) => item.dueDate === "2026-12-10")!;
  const firstRow = plan.locator(`.plan-step-row:has([id="plan-step-title-${first.id}"])`);
  await firstRow.getByLabel("Step title").fill("Read revised chapter");
  await firstRow.getByLabel("Due date (Gregorian)").fill("2026-12-11");
  await firstRow.getByRole("button", { name: "Save step" }).click();
  await expect(plan.locator(`[id="plan-step-date-${first.id}"]`)).toHaveValue("2026-12-11");
  await plan.getByRole("button", { name: "Preview" }).click();
  await plan.getByRole("button", { name: "Apply steps" }).click();
  const reapplied = await (await page.request.get(`/api/goals/${goalId}/plan`)).json() as typeof initial;
  expect(reapplied.items).toHaveLength(2);
  expect(reapplied.items.find((item) => item.id === first.id)).toMatchObject({
    title: "Read revised chapter", dueDate: "2026-12-11" });
  const completed = await page.request.patch(`/api/tasks/${first.id}`, { headers, data: {
    status: "done", expectedVersion: reapplied.items.find((item) => item.id === first.id)!.version,
    operationId: crypto.randomUUID(),
  } });
  expect(completed.status()).toBe(200);
  await page.reload();
  await expect(page.locator(".module-metric").first()).toHaveText("1");
  await expect(page.locator(`[id="plan-step-title-${first.id}"]`)).toBeDisabled();
  const completedTask = await completed.json() as { version: number };
  const reopened = await page.request.patch(`/api/tasks/${first.id}`, { headers, data: {
    status: "open", expectedVersion: completedTask.version, operationId: crypto.randomUUID(),
  } });
  expect(reopened.status()).toBe(200);
  await page.reload();
  await expect(page.locator(".module-metric").first()).toHaveText("0");
  await expect(page.locator(`[id="plan-step-title-${first.id}"]`)).toBeEnabled();
  await page.goto(`/fa/goals/${goalId}`);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { name: "گام‌های ثبت‌شده" })).toBeVisible();
});

test.describe("weather provider states", () => {
test.use({ serviceWorkers: "block" });
test("weather default city persists and weather failure does not hide air quality", async ({ page, request }) => {
  const address = `lifeos-weather-${Date.now().toString(36)}@example.test`;
  await createAndSignIn(page, request, address);
  await page.route(/\/api\/weather\/geocode\?/, async (route) => {
    const query = new URL(route.request().url()).searchParams.get("q") ?? "";
    const city = query.toLowerCase().includes("tabriz")
      ? { name: "Tabriz", country: "Iran", countryCode: "IR", latitude: 38.0962,
        longitude: 46.2738, timezone: "Asia/Tehran" }
      : { name: "Shiraz", country: "Iran", countryCode: "IR", latitude: 29.5918,
        longitude: 52.5837, timezone: "Asia/Tehran" };
    await route.fulfill({ json: { items: [city] } });
  });
  let partialErrorId: string | null = null;
  await page.route(/\/api\/weather\/forecast\?/, async (route) => {
    const id = new URL(route.request().url()).searchParams.get("location");
    const listing = await (await page.request.get("/api/weather/locations")).json() as {
      items: { id: string }[] };
    const location = listing.items.find((item) => item.id === id);
    await route.fulfill({ json: { location,
      weather: { status: id === partialErrorId ? "error" : "cached", data: null,
        fetchedAt: null, sourceTimestamp: null },
      air: id === partialErrorId ? { status: "live", data: { current: { us_aqi: 70, pm2_5: 15 } },
        fetchedAt: new Date().toISOString(), sourceTimestamp: new Date().toISOString() }
        : { status: "cached", data: null, fetchedAt: null, sourceTimestamp: null },
    } });
  });
  await page.goto("/en/weather");
  await expect(page.getByRole("heading", { name: "Current and forecast · Tehran" })).toBeVisible();
  await page.getByLabel("Search city").fill("Shiraz");
  await page.getByRole("button", { name: "Shiraz, Iran · Asia/Tehran" }).click();
  await expect(page.getByRole("heading", { name: "Current and forecast · Shiraz" })).toBeVisible();
  await page.getByRole("button", { name: "Use this city by default" }).click();
  await expect(page.getByRole("button", { name: "Shiraz, Iran · Default" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Current and forecast · Shiraz" })).toBeVisible();
  await page.getByLabel("Search city").fill("Tabriz");
  await page.getByRole("button", { name: "Tabriz, Iran · Asia/Tehran" }).click();
  await expect(page.getByRole("heading", { name: "Current and forecast · Tabriz" })).toBeVisible();
  const before = await (await page.request.get("/api/weather/locations")).json() as {
    items: { id: string; name: string; order: number }[]; defaultLocationId: string };
  const shiraz = before.items.find((item) => item.name === "Shiraz")!;
  const tabriz = before.items.find((item) => item.name === "Tabriz")!;
  expect(before.defaultLocationId).toBe(shiraz.id);
  await page.getByRole("button", { name: "Move Tabriz up" }).click();
  await expect.poll(async () => {
    const reordered = await (await page.request.get("/api/weather/locations")).json() as typeof before;
    return reordered.items.slice(1).map((item) => item.id);
  }).toEqual([tabriz.id, shiraz.id]);
  await page.getByRole("button", { name: "Remove Shiraz" }).click();
  await expect.poll(async () => {
    const current = await (await page.request.get("/api/weather/locations")).json() as typeof before;
    return current.items.some((item) => item.id === shiraz.id);
  }).toBe(false);
  await page.reload();
  const after = await (await page.request.get("/api/weather/locations")).json() as typeof before;
  expect(after.defaultLocationId).toBe("tehran");
  expect(after.items.some((item) => item.id === shiraz.id)).toBe(false);
  await expect(page.getByRole("heading", { name: "Current and forecast · Tehran" })).toBeVisible();
  partialErrorId = tabriz.id;
  await page.getByRole("button", { name: "Tabriz, Iran" }).click();
  await expect(page.getByRole("heading", { name: "Current and forecast · Tabriz" })).toBeVisible();
  await expect(page.getByText("Data unavailable.")).toBeVisible();
  await expect(page.getByText("US AQI: 70", { exact: false })).toBeVisible();
  await page.goto("/fa/weather");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { name: "آب‌وهوا" })).toBeVisible();
});
});

test("offline note edits sync after reconnect and the account can export and delete its data", async ({ page, request, baseURL }) => {
  const address = `lifeos-offline-${Date.now().toString(36)}@example.test`;
  await createAndSignIn(page, request, address);
  const noteId = await page.evaluate(async () => {
    const response = await fetch("/api/notes", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Offline test note", body: "Original", journalDate: null, tags: [],
        operationId: crypto.randomUUID()
      })
    });
    if (!response.ok) throw new Error("NOTE_CREATE_FAILED");
    return (await response.json() as { id: string }).id;
  });
  await page.goto(`/en/notes/${noteId}`);
  await expect(page.getByLabel("Plain text; use [ ] for checklist items")).toHaveValue("Original");
  await page.context().setOffline(true);
  await page.getByLabel("Plain text; use [ ] for checklist items").fill("Saved while offline");
  await expect(page.getByLabel("Plain text; use [ ] for checklist items")).toHaveValue("Saved while offline");
  await expect(page.getByText("Queued for sync")).toBeVisible({ timeout: 15000 });
  await page.context().setOffline(false);
  await expect.poll(async () => {
    const response = await page.request.get(`/api/notes/${noteId}`);
    return (await response.json() as { body: string }).body;
  }, { timeout: 20000 }).toBe("Saved while offline");
  await page.reload();
  await expect(page.getByLabel("Plain text; use [ ] for checklist items")).toHaveValue("Saved while offline");
  const beforeConflict = await page.request.get(`/api/notes/${noteId}`);
  const current = await beforeConflict.json() as { version: number };
  await page.context().setOffline(true);
  await page.getByLabel("Plain text; use [ ] for checklist items").fill("Keep this local version");
  await expect(page.getByText("Queued for sync")).toBeVisible({ timeout: 15000 });
  const otherEdit = await page.request.patch(`/api/notes/${noteId}`, {
    headers: { Origin: baseURL || "http://localhost:3000" },
    data: { body: "Changed on another device", expectedVersion: current.version, operationId: crypto.randomUUID() },
  });
  expect(otherEdit.status()).toBe(200);
  await page.context().setOffline(false);
  await expect(page.getByText("Version conflict")).toBeVisible({ timeout: 20000 });
  await page.getByRole("button", { name: "Save as a separate copy" }).click();
  await expect(page).toHaveURL(/\/en\/notes\/[0-9a-f]{24}$/);
  await expect(page.getByRole("heading", { name: "Offline test note (copy)" })).toBeVisible();
  await expect(page.getByLabel("Plain text; use [ ] for checklist items")).toHaveValue("Keep this local version");
  await page.getByRole("button", { name: "Insert checklist item" }).click();
  await expect(page.getByLabel("Plain text; use [ ] for checklist items")).toHaveValue(/- \[ \]/, { timeout: 5000 });
  await page.getByRole("group", { name: "Note checklist" }).getByRole("checkbox").check({ timeout: 10000 });
  await expect(page.getByLabel("Plain text; use [ ] for checklist items")).toHaveValue(/- \[x\]/);
  const backupResponse = await page.request.get("/api/account/backup?format=json");
  expect(backupResponse.status()).toBe(200);
  const backup = await backupResponse.json() as { format: string; collections: { notes: { title: string }[] } };
  expect(backup.format).toBe("lifeos-backup");
  expect(backup.collections.notes.some((item) => item.title === "Offline test note")).toBe(true);
  await page.goto("/en/settings");
  await page.getByLabel("Password", { exact: true }).fill("A-long-test-password-2026!");
  await page.getByLabel("Enter your account email to confirm").fill(address);
  await expect(page.getByLabel("Enter your account email to confirm")).toHaveValue(address);
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue("A-long-test-password-2026!");
  await expect(page.getByLabel("Enter your account email to confirm")).toHaveAttribute("placeholder", address);
  await expect(page.getByRole("button", { name: "Permanently delete account" })).toBeEnabled();
  await page.getByRole("button", { name: "Permanently delete account" }).click();
  await expect(page).toHaveURL(/\/en\/login$/, { timeout: 20000 });
  expect((await page.request.get(`/api/notes/${noteId}`)).status()).toBe(401);
});

test("note Markdown preview is safe and selected text creates a linked task", async ({ page, request }) => {
  await createAndSignIn(page, request, `lifeos-note-preview-${crypto.randomUUID().slice(0, 8)}@example.test`);
  const body = [
    "# Personal plan", "", "- [ ] Prepare review", "", "| Item | State |", "| --- | --- |",
    "| Draft | Open |", "", "[good](https://example.com/)",
    "[bad](javascript:alert(1))", "![remote](https://example.test/track.png)",
    "<script>alert('unsafe')</script>",
  ].join("\n");
  const noteId = await page.evaluate(async (content) => {
    const response = await fetch("/api/notes", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Markdown QA note", body: content, journalDate: null,
        tags: [], operationId: crypto.randomUUID() }),
    });
    if (!response.ok) throw new Error("NOTE_CREATE_FAILED");
    return (await response.json() as { id: string }).id;
  }, body);
  await page.goto(`/en/notes/${noteId}`);
  await page.getByRole("button", { name: "Preview Markdown" }).click();
  const preview = page.getByRole("region", { name: "Note preview" });
  await expect(preview.getByRole("heading", { name: "Personal plan" })).toBeVisible();
  await expect(preview.getByRole("table")).toContainText("Draft");
  await expect(preview.locator('a[href="https://example.com/"]')).toHaveCount(1);
  await expect(preview.locator("script, img, a[href^='javascript:']")).toHaveCount(0);
  await page.getByRole("button", { name: "Hide preview" }).click();
  await expect(preview).toBeHidden();
  const textarea = page.getByLabel("Plain text; use [ ] for checklist items");
  await textarea.evaluate((field: HTMLTextAreaElement) => {
    const start = field.value.indexOf("Prepare review");
    field.focus();
    field.setSelectionRange(start, start + "Prepare review".length);
  });
  await page.getByRole("button", { name: "Turn selected text into a task" }).click();
  const taskLink = page.getByRole("link", { name: "Open the created task" });
  await expect(taskLink).toBeVisible();
  await taskLink.click();
  await expect(page.getByRole("heading", { name: "Prepare review" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Related items" }).locator("..").getByRole("link", { name: "Markdown QA note" })).toBeVisible();
  await page.goto(`/fa/notes/${noteId}`);
  await page.getByRole("button", { name: "پیش‌نمایش Markdown" }).click();
  await expect(page.getByRole("region", { name: "پیش‌نمایش یادداشت" }).getByRole("heading", { name: "Personal plan" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
});

test("locally generated ambient audio persists or reports a real playback failure", async ({ page, request }) => {
  const address = `lifeos-ambient-${Date.now().toString(36)}@example.test`;
  await createAndSignIn(page, request, address);
  await page.goto("/en/audio");
  await page.getByRole("button", { name: "Play rain" }).click();
  const stopRain = page.getByRole("button", { name: "Stop rain" });
  const playbackError = page.getByRole("alert").filter({ hasText: /Ambient audio (did not start|is unsupported)/ });
  await expect(stopRain.or(playbackError)).toBeVisible();
  if (await playbackError.isVisible()) {
    await expect(stopRain).toHaveCount(0);
    return;
  }
  await page.locator('a[href="/en/today"]:visible').click();
  await expect(page.getByRole("button", { name: "Stop ambience" })).toBeVisible();
  await page.getByRole("button", { name: "Stop ambience" }).click();
  await expect(page.getByRole("button", { name: "Stop ambience" })).toHaveCount(0);
});

test.describe("bookmark metadata browser request", () => {
test.use({ serviceWorkers: "block" });
test("unsafe bookmark metadata cannot block manual save", async ({ page, request }) => {
  const address = `lifeos-bookmark-${Date.now().toString(36)}@example.test`;
  await createAndSignIn(page, request, address);
  await page.goto("/en/bookmarks");
  await page.getByLabel("URL").fill("https://127.0.0.1/private");
  await page.getByRole("button", { name: "Fetch page details" }).click();
  await expect(page.getByText("Could not load page details. You can enter the title and description manually.")).toBeVisible();
  await page.getByLabel("Title").fill("A manually saved link");
  await page.getByLabel("Description").fill("No page fetch needed");
  await page.getByRole("button", { name: "Save link" }).click();
  await expect(page.getByRole("link", { name: "A manually saved link" })).toBeVisible();
  await page.route("**/api/bookmarks/metadata", async (route) => {
    expect(route.request().method()).toBe("POST");
    await route.fulfill({ status: 200, contentType: "application/json",
      body: JSON.stringify({ title: "Fetched page title", description: "Fetched page description" }) });
  });
  await page.getByLabel("URL").fill("https://example.com/story");
  await page.getByRole("button", { name: "Fetch page details" }).click();
  await expect(page.getByLabel("Title")).toHaveValue("Fetched page title");
  await expect(page.getByLabel("Description")).toHaveValue("Fetched page description");
  await page.getByRole("button", { name: "Save link" }).click();
  await expect(page.getByRole("link", { name: "Fetched page title" })).toBeVisible();
});
});

test("private PDF renders and reading progress requires a recorded session", async ({ page, request }) => {
  const address = `lifeos-pdf-${Date.now().toString(36)}@example.test`;
  await createAndSignIn(page, request, address);
  await page.goto("/en/library");
  await expect(page.getByLabel("Private file")).toBeEnabled();
  await page.getByLabel("Private file").setInputFiles({ name: "browser-test.pdf", mimeType: "application/pdf", buffer: samplePdf(true) });
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByLabel("PDF file").locator("option", { hasText: "browser-test.pdf" })).toHaveCount(1);
  await page.getByLabel("Title").fill("Browser PDF");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("link", { name: /Browser PDF/ }).click();
  const canvas = page.locator('canvas[aria-label="Page 1"]');
  await expect.poll(() => canvas.evaluate((item) => (item as HTMLCanvasElement).width)).toBeGreaterThan(0);
  await expect(page.getByText("Recorded progress through page 0.")).toBeVisible();
  await page.getByRole("button", { name: "Start reading session" }).click();
  await page.getByRole("button", { name: "Finish and record session" }).click();
  await expect(page.getByText("Recorded progress through page 1.")).toBeVisible();
  await page.goto("/en/library");
  await expect(page.getByLabel("Private file")).toBeEnabled();
  await page.getByLabel("Private file").setInputFiles({ name: "image-only.pdf", mimeType: "application/pdf", buffer: samplePdf(false) });
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByLabel("PDF file").locator("option", { hasText: "image-only.pdf" })).toHaveCount(1);
  await page.getByLabel("Title").fill("Image only PDF");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("link", { name: /Image only PDF/ }).click();
  await expect(page.getByText(/This may be a scanned PDF; OCR is not available/)).toBeVisible();
});

test("mobile files, PDF library, notifications and numeric controls work without randomUUID", async ({ page, request, baseURL }, testInfo) => {
  test.setTimeout(180000);
  await createAndSignIn(page, request, `lifeos-mobile-${crypto.randomUUID().slice(0, 8)}@example.test`);
  await page.addInitScript(() => {
    Object.defineProperty(Crypto.prototype, "randomUUID", { configurable: true, value: undefined });
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
  });
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(`${new URL(page.url()).pathname}: ${error.message}`));

  await page.goto("/en/files");
  await expect(page.getByRole("heading", { name: "Private files" })).toBeVisible();
  await expect(page.getByLabel("Private file")).toBeEnabled();
  expect(await page.evaluate(() => typeof crypto.randomUUID)).toBe("undefined");
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
  const headers = { Origin: baseURL! };
  const image = await sharp({ create: { width: 120, height: 90, channels: 3,
    background: "#4569a8" } }).png().toBuffer();
  const imageUpload = await page.request.post("/api/files", { headers, multipart: {
    operationId: crypto.randomUUID(), file: { name: "phone-image.png", mimeType: "image/png", buffer: image },
  } });
  expect(imageUpload.status()).toBe(201);
  const imageFile = await imageUpload.json() as { id: string };
  await page.goto(`/en/files/${imageFile.id}`);
  await expect(page.getByRole("heading", { name: "phone-image.png" }).first()).toBeVisible();
  const preview = page.locator(`img[src="/api/files/${imageFile.id}/content"]`);
  await expect.poll(() => preview.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBe(120);

  const pdfUpload = await page.request.post("/api/files", { headers, multipart: {
    operationId: crypto.randomUUID(), file: { name: "phone-book.pdf", mimeType: "application/pdf", buffer: samplePdf(true) },
  } });
  expect(pdfUpload.status()).toBe(201);
  const pdfFile = await pdfUpload.json() as { id: string };
  await page.goto(`/en/files/${pdfFile.id}`);
  await expect(page.getByRole("heading", { name: "phone-book.pdf" }).first()).toBeVisible();
  await expect.poll(() => page.locator('canvas[aria-label="PDF preview"]').evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    const pixels = canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data;
    if (!pixels) return 0;
    let ink = 0;
    for (let index = 0; index < pixels.length; index += 4)
      if (pixels[index + 3] > 0 && pixels[index] < 128 && pixels[index + 1] < 128 && pixels[index + 2] < 128) ink++;
    return ink;
  }), { timeout: 30000 }).toBeGreaterThan(10);
  await expect(page.locator(".file-pdf-preview [role=alert]")).toHaveCount(0);
  expect((await page.request.get(`/api/files/${pdfFile.id}/content`)).status()).toBe(200);

  await page.goto("/en/library");
  await expect(page.getByRole("heading", { name: "PDF library" })).toBeVisible();
  await chooseOption(page, page.getByLabel("PDF file"), pdfFile.id);
  await page.getByLabel("Title", { exact: true }).fill("Phone book");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("link", { name: /Phone book/ }).click();
  const canvas = page.locator('canvas[aria-label="Page 1"]');
  await expect.poll(() => canvas.evaluate((element) => {
    const pageCanvas = element as HTMLCanvasElement;
    const pixels = pageCanvas.getContext("2d")?.getImageData(0, 0, pageCanvas.width, pageCanvas.height).data;
    if (!pixels) return 0;
    let ink = 0;
    for (let index = 0; index < pixels.length; index += 4)
      if (pixels[index + 3] > 0 && pixels[index] < 128 && pixels[index + 1] < 128 && pixels[index + 2] < 128) ink++;
    return ink;
  }), { timeout: 30000 }).toBeGreaterThan(10);

  await page.goto("/en/notifications");
  await expect(page.getByRole("heading", { name: "Notification preferences" })).toBeVisible();
  const reminderDue = await page.evaluate(() => {
    const date = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const part = (value: number) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}T${part(date.getHours())}:${part(date.getMinutes())}`;
  });
  await page.getByLabel("Title", { exact: true }).fill("Phone reminder");
  await page.getByLabel("Message").fill("Check mobile notifications");
  await page.getByLabel("Local time").fill(reminderDue);
  await page.getByRole("button", { name: "Save reminder" }).click();
  const reminderRow = page.locator(".list-row").filter({ hasText: "Phone reminder" });
  await expect(reminderRow).toBeVisible();
  await reminderRow.getByRole("button", { name: "Cancel" }).click();
  await expect(reminderRow).toHaveCount(0);
  const hideSensitive = page.getByRole("checkbox", { name: "Hide sensitive content in external notifications" });
  await expect(hideSensitive).toBeVisible();
  await hideSensitive.check();
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Preferences saved." })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("checkbox", { name: "Hide sensitive content in external notifications" })).toBeChecked();
  await expect(page.locator(".offline-sync-banner")).toHaveCount(0);
  const checkboxWidths = await page.locator('input[type="checkbox"]').evaluateAll((inputs) =>
    inputs.map((input) => (input as HTMLInputElement).getBoundingClientRect().width));
  expect(checkboxWidths.every((width) => width >= 19 && width <= 21)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.getByRole("checkbox", { name: "Hide sensitive content in external notifications" }).scrollIntoViewIfNeeded();
  const screenshotDir = process.env.LIFEOS_QA_SCREENSHOTS_DIR || testInfo.outputPath();
  await mkdir(screenshotDir, { recursive: true });
  await page.screenshot({ path: join(screenshotDir, `${testInfo.project.name}-mobile-notifications.png`) });

  await page.goto("/en/focus");
  const target = page.locator("#focus-target");
  await expect(target).toBeVisible();
  await expect(target).toHaveAttribute("inputmode", "numeric");
  await expect.poll(() => target.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize) || 0))
    .toBeGreaterThanOrEqual(16);
  await expect.poll(() => page.getByRole("button").first()
    .evaluate((element) => getComputedStyle(element).touchAction)).toBe("manipulation");
  await target.focus();
  const original = await target.inputValue();
  await page.keyboard.type("eabc");
  await expect(target).toHaveValue(original);
  await page.goto("/fa/files");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByLabel("فایل خصوصی")).toBeEnabled();
  await page.goto("/fa/library");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByLabel("فایل خصوصی")).toBeEnabled();
  const applicationErrors = pageErrors.filter((message) => !message.includes("due to access control checks."));
  expect(applicationErrors).toEqual([]);
});

test("all enabled modules open in Persian and English on a mobile HTTP preview", async ({ page, request }) => {
  test.setTimeout(300000);
  await createAndSignIn(page, request, `lifeos-module-smoke-${crypto.randomUUID().slice(0, 8)}@example.test`);
  await page.addInitScript(() => {
    Object.defineProperty(Crypto.prototype, "randomUUID", { configurable: true, value: undefined });
  });
  const routes = [...new Set(modules.filter((item) => item.route !== null).map((item) => item.route)),
    "projects", "today", "more"];
  const failures: string[] = [];
  page.on("pageerror", (error) => {
    if (!error.message.includes("due to access control checks."))
      failures.push(`${new URL(page.url()).pathname}: ${error.message}`);
  });
  for (const locale of ["fa", "en"] as const) {
    for (const route of routes) {
      const path = `/${locale}${route ? `/${route}` : ""}`;
      try {
        const response = await page.goto(path);
        if (!response || response.status() >= 400) throw new Error(`HTTP ${response?.status() ?? "none"}`);
        await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 10000 });
        await expect(page.getByText("Application error: a client-side exception has occurred")).toHaveCount(0);
        await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
        const mobileGeometry = await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          badCheckboxes: Array.from(document.querySelectorAll('input[type="checkbox"]'))
            .filter((input) => { const width = input.getBoundingClientRect().width; return width > 0 && (width < 19 || width > 24); }).length,
          overlappingCheckboxLabels: (() => {
            const labels = Array.from(document.querySelectorAll("label"))
              .filter((label) => label.querySelector('input[type="checkbox"]'))
              .map((label) => label.getBoundingClientRect()).filter((box) => box.width > 0 && box.height > 0);
            let overlaps = 0;
            for (let first = 0; first < labels.length; first++) for (let second = first + 1; second < labels.length; second++) {
              const a = labels[first]; const b = labels[second];
              if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
                Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2) overlaps++;
            }
            return overlaps;
          })(),
          numberFieldsWithoutKeyboard: Array.from(document.querySelectorAll('input[type="number"]'))
            .filter((input) => (input as HTMLInputElement).inputMode !== "numeric").length,
        }));
        if (mobileGeometry.overflow || mobileGeometry.badCheckboxes || mobileGeometry.overlappingCheckboxLabels ||
          mobileGeometry.numberFieldsWithoutKeyboard)
          failures.push(`${path}: ${JSON.stringify(mobileGeometry)}`);
      } catch (reason) {
        failures.push(`${path}: ${reason instanceof Error ? reason.message.split("\n")[0] : String(reason)}`);
      }
    }
  }
  expect(failures).toEqual([]);
});

test("correcting a reading session recalculates the linked goal", async ({ page, request, baseURL }) => {
  const address = `lifeos-reading-fix-${Date.now().toString(36)}@example.test`;
  await createAndSignIn(page, request, address);
  const created = await page.request.post("/api/goals", { headers: { Origin: baseURL! },
    data: { title: "Read a private book", description: "", taskTitle: "Start reading",
      operationId: crypto.randomUUID() } });
  expect(created.status()).toBe(201);
  const { goalId } = await created.json() as { goalId: string };
  await page.goto("/en/library");
  await expect(page.getByLabel("Private file")).toBeEnabled();
  await page.getByLabel("Private file").setInputFiles({ name: "correction-test.pdf",
    mimeType: "application/pdf", buffer: samplePdf(true, 3) });
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByLabel("PDF file").locator("option", { hasText: "correction-test.pdf" })).toHaveCount(1);
  await page.getByLabel("Title").fill("Corrected PDF");
  await chooseOption(page, page.getByLabel("Related goal"), goalId);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("link", { name: /Corrected PDF/ }).click();
  const canvas = page.locator('canvas[aria-label="Page 1"]');
  const retryPdf = page.getByRole("button", { name: "Retry PDF" });
  await expect.poll(async () => {
    if (await retryPdf.isVisible()) await retryPdf.click();
    return await canvas.count() ? canvas.evaluate((item) => (item as HTMLCanvasElement).width) : 0;
  }, { timeout: 30000 }).toBeGreaterThan(0);
  expect((await (await page.request.get(`/api/goals/${goalId}`)).json()).progress).toBe("0");
  await page.getByRole("button", { name: "Start reading session" }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByLabel("Page", { exact: true })).toHaveValue("2");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByLabel("Page", { exact: true })).toHaveValue("3");
  await page.getByRole("button", { name: "Finish and record session" }).click();
  await expect(page.getByText("Recorded progress through page 3.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recorded reading sessions" })).toBeVisible();
  expect((await (await page.request.get(`/api/goals/${goalId}`)).json()).progress).toBe("3");
  await page.getByLabel("Ending page").fill("1");
  await page.getByLabel("Correction reason").fill("Wrong ending page");
  await page.getByRole("button", { name: "Correct session" }).click();
  await expect(page.getByText("Recorded progress through page 1.")).toBeVisible();
  expect((await (await page.request.get(`/api/goals/${goalId}`)).json()).progress).toBe("1");
  await page.reload();
  await expect(page.getByLabel("Ending page")).toHaveValue("1");
  await page.goto(`/fa/goals/${goalId}`);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator(".module-metric").first()).toHaveText("1");
});

test("owned image thumbnails and a theme background stay private across accounts", async ({ page, request, baseURL }) => {
  const marker = `theme-image-${crypto.randomUUID().slice(0, 8)}`;
  await createAndSignIn(page, request, `${marker}-a@example.test`);
  const png = await sharp({ create: { width: 640, height: 480, channels: 3,
    background: "#203050" } }).png().toBuffer();
  const uploaded = await page.request.post("/api/files", { headers: { Origin: baseURL! }, multipart: {
    operationId: crypto.randomUUID(), file: { name: `${marker}.png`, mimeType: "image/png", buffer: png },
  } });
  expect(uploaded.status()).toBe(201);
  const file = await uploaded.json() as { id: string };
  const thumbnail = await page.request.get(`/api/files/${file.id}/thumbnail`);
  expect(thumbnail.status()).toBe(200);
  expect(thumbnail.headers()["content-type"]).toBe("image/webp");
  const dimensions = await sharp(Buffer.from(await thumbnail.body())).metadata();
  expect(dimensions.width).toBeLessThanOrEqual(1280);
  expect(dimensions.height).toBeLessThanOrEqual(720);
  await page.goto("/en/settings");
  await chooseOption(page, page.getByLabel("Personal background image"), file.id);
  await page.getByLabel("Theme name").fill("Private wallpaper");
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.locator(".app-shell")).toHaveCSS("--app-wallpaper", new RegExp(file.id));
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator(".app-shell")).toHaveCSS("--app-wallpaper", "none");
  await page.getByRole("button", { name: "Save theme" }).click();
  await expect(page.getByRole("button", { name: /Private wallpaper · Active/ })).toBeVisible();
  await page.reload();
  await expect(page.locator(".app-shell")).toHaveCSS("--app-wallpaper", new RegExp(file.id));
  await page.getByRole("button", { name: "Sign out" }).click();
  await createAndSignIn(page, request, `${marker}-b@example.test`);
  expect((await page.request.get(`/api/files/${file.id}/thumbnail`)).status()).toBe(404);
});

test("ten themes and three quality levels fit supported viewport widths in both directions", async ({ page, request }, testInfo) => {
  test.setTimeout(180000);
  await createAndSignIn(page, request, `lifeos-visual-${crypto.randomUUID().slice(0, 8)}@example.test`);
  const screenshotDir = process.env.LIFEOS_QA_SCREENSHOTS_DIR || testInfo.outputPath();
  await mkdir(screenshotDir, { recursive: true });
  async function capture(name: string) {
    const path = join(screenshotDir, `${testInfo.project.name}-${name}.png`);
    await page.screenshot({ path });
    await testInfo.attach(name, { path, contentType: "image/png" });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await capture("dashboard-en-desktop");
  await page.goto("/en/search");
  await page.getByLabel("Search").fill("unmatchable-visual-query");
  await expect(page.getByText("No results found.")).toBeVisible();
  await capture("search-empty-en-desktop");
  await page.goto("/en/settings");
  const widths = [320, 360, 390, 430, 768, 1440];
  for (const id of themeIds) {
    await page.getByRole("button", { name: themes[id].name }).click();
    await expect(page.getByRole("button", { name: themes[id].name })).toHaveClass(/is-active/);
    for (const quality of ["lite", "balanced", "full"]) {
      await chooseOption(page, page.getByLabel("Glass quality"), quality);
      await expect(page.locator(".app-shell")).toHaveAttribute("data-quality", quality);
      for (const width of widths) {
        await page.setViewportSize({ width, height: 800 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
          `${id}, ${quality}, ${width}px`).toBe(true);
      }
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await capture("settings-en-desktop");
  await page.getByRole("button", { name: /فارسی RTL/ }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
      `fa, ${width}px`).toBe(true);
  }
  await page.setViewportSize({ width: 320, height: 800 });
  await capture("settings-fa-320");
  await page.goto("/fa");
  await expect(page.getByRole("heading", { name: "داشبورد زندگی" })).toBeVisible();
  await capture("dashboard-fa-320");
});

test("routine edits preserve a completed day's step history", async ({ page, request }) => {
  const address = `lifeos-routine-${Date.now().toString(36)}@example.test`;
  await createAndSignIn(page, request, address);
  await page.goto("/en/habits");
  await page.getByLabel("Routine name").fill("Morning routine");
  await page.getByLabel("One step per line").fill("Water\nRead");
  await page.getByRole("button", { name: "Create routine" }).click();
  await expect(page.getByRole("heading", { name: "Morning routine" })).toBeVisible();
  await page.getByRole("checkbox", { name: "Water" }).click();
  await expect(page.getByRole("checkbox", { name: "Water" })).toBeChecked();
  await page.getByRole("checkbox", { name: "Read" }).click();
  await expect(page.getByRole("checkbox", { name: "Read" })).toBeChecked();
  await expect(page.getByText("1 complete days in the last 30 days")).toBeVisible();
  await page.getByRole("button", { name: "Edit routine" }).click();
  const edit = page.locator("form").filter({ has: page.getByRole("button", { name: "Save changes" }) });
  await edit.getByLabel("Routine name").fill("Better morning routine");
  await edit.getByRole("button", { name: "Remove step" }).last().click();
  await edit.getByRole("button", { name: "Add step" }).click();
  await edit.getByLabel("Step 2").fill("Walk");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: "Better morning routine" })).toBeVisible();
  await expect(page.getByText("1 complete days in the last 30 days")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Read" })).toBeChecked();
  await page.getByText("Last 30 days", { exact: true }).click();
  await expect(page.getByText(/2 of 2 steps · complete/)).toBeVisible();
  await page.getByRole("button", { name: "Edit routine" }).click();
  await expect(page.locator("form").filter({ has: page.getByRole("button", { name: "Save changes" }) })
    .getByLabel("Step 2")).toHaveValue("Walk");
});

test("second account cannot read or reuse private notes, PDFs, files and custom records", async ({ browser, page, request, baseURL }) => {
  const marker = `private-${crypto.randomUUID().slice(0, 8)}`;
  const origin = baseURL || "http://localhost:3000";
  await createAndSignIn(page, request, `${marker}-a@example.test`);
  const headers = { Origin: origin };
  const noteResponse = await page.request.post("/api/notes", { headers, data: {
    title: marker, body: "Only account A", operationId: crypto.randomUUID(),
  } });
  expect(noteResponse.status()).toBe(201);
  const note = await noteResponse.json() as { id: string };
  const fileResponse = await page.request.post("/api/files", { headers, multipart: {
    operationId: crypto.randomUUID(), file: { name: `${marker}.pdf`, mimeType: "application/pdf", buffer: samplePdf(true) },
  } });
  expect(fileResponse.status()).toBe(201);
  const file = await fileResponse.json() as { id: string };
  const bookResponse = await page.request.post("/api/books", { headers, data: {
    fileId: file.id, title: marker, operationId: crypto.randomUUID(),
  } });
  expect(bookResponse.status()).toBe(201);
  const book = await bookResponse.json() as { value: { id: string } };
  const collectionResponse = await page.request.post("/api/collections", { headers, data: {
    name: marker, fields: [], operationId: crypto.randomUUID(),
  } });
  expect(collectionResponse.status()).toBe(201);
  const collection = await collectionResponse.json() as { value: { id: string } };
  const recordResponse = await page.request.post(`/api/collections/${collection.value.id}/records`, { headers, data: {
    title: marker, values: {}, operationId: crypto.randomUUID(),
  } });
  expect(recordResponse.status()).toBe(201);
  const record = await recordResponse.json() as { value: { id: string } };

  const secondContext = await browser.newContext();
  try {
    const second = await secondContext.newPage();
    await createAndSignIn(second, request, `${marker}-b@example.test`);
    for (const path of [
      `/api/notes/${note.id}`, `/api/files/${file.id}`, `/api/files/${file.id}/content`,
      `/api/books/${book.value.id}`, `/api/collections/${collection.value.id}`, `/api/records/${record.value.id}`,
    ]) expect((await second.request.get(path)).status(), path).toBe(404);
    const search = await second.request.get(`/api/search?q=${encodeURIComponent(marker)}`);
    expect(search.status()).toBe(200);
    expect((await search.json() as { count: number }).count).toBe(0);
    const backup = await second.request.get("/api/account/backup?format=json");
    expect(backup.status()).toBe(200);
    expect(await backup.text()).not.toContain(marker);
    expect((await second.request.patch(`/api/notes/${note.id}`, { headers, data: {
      body: "Unauthorized", expectedVersion: 1, operationId: crypto.randomUUID(),
    } })).status()).toBe(404);
    expect((await second.request.post("/api/books", { headers, data: {
      fileId: file.id, title: "Stolen PDF", operationId: crypto.randomUUID(),
    } })).status()).toBe(400);
    expect((await second.request.post(`/api/collections/${collection.value.id}/records`, { headers, data: {
      title: "Stolen record", values: {}, operationId: crypto.randomUUID(),
    } })).status()).toBe(400);
    const forged = await second.request.post("/api/notes", { headers, data: {
      ownerId: note.id, title: "Forged owner", body: "Still owned by B", operationId: crypto.randomUUID(),
    } });
    expect(forged.status()).toBe(201);
    const forgedNote = await forged.json() as { id: string };
    expect((await page.request.get(`/api/notes/${forgedNote.id}`)).status()).toBe(404);
  } finally { await secondContext.close(); }
});

test("task filters are owner scoped, timezone aware and paginated", async ({ page, request, baseURL }) => {
  await createAndSignIn(page, request, `lifeos-task-filter-${crypto.randomUUID().slice(0, 8)}@example.test`);
  const headers = { Origin: baseURL || "http://localhost:3000" };
  const createProject = async (title: string) => {
    const response = await page.request.post("/api/projects", { headers, data: { title, operationId: crypto.randomUUID() } });
    expect(response.status()).toBe(201);
    return (await response.json() as { id: string }).id;
  };
  const firstProject = await createProject("Filter project one");
  const secondProject = await createProject("Filter project two");
  const today = localDate(new Date(), "Asia/Tehran");
  for (const [title, projectId, dueDate] of [
    ["Overdue scoped task", firstProject, dateMinusDays(today, 1)],
    ["Today scoped task", firstProject, today],
    ["Future other project task", secondProject, dateMinusDays(today, -1)],
  ]) {
    const response = await page.request.post("/api/tasks", { headers, data: {
      title, projectId, dueDate, operationId: crypto.randomUUID(),
    } });
    expect(response.status()).toBe(201);
  }
  const firstPage = await page.request.get(`/api/tasks?projectId=${firstProject}&limit=1`);
  expect(firstPage.status()).toBe(200);
  const firstData = await firstPage.json() as { items: { title: string }[]; nextCursor: string };
  expect(firstData.items).toHaveLength(1);
  expect(firstData.nextCursor).toBeTruthy();
  const next = await page.request.get(`/api/tasks?projectId=${firstProject}&limit=1&cursor=${encodeURIComponent(firstData.nextCursor)}`);
  expect((await next.json() as { items: { title: string }[] }).items).toHaveLength(1);
  const overdue = await page.request.get(`/api/tasks?projectId=${firstProject}&due=overdue`);
  expect((await overdue.json() as { items: { title: string }[] }).items.map((item) => item.title)).toEqual(["Overdue scoped task"]);
  const todays = await page.request.get(`/api/tasks?projectId=${firstProject}&due=today`);
  expect((await todays.json() as { items: { title: string }[] }).items.map((item) => item.title)).toEqual(["Today scoped task"]);
  await page.goto("/en/tasks");
  await chooseOption(page, page.getByLabel("Project", { exact: true }), firstProject);
  await chooseOption(page, page.getByLabel("Due filter"), "overdue");
  await expect(page.getByRole("link", { name: "Overdue scoped task" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Future other project task" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("link", { name: "Overdue scoped task" })).toBeVisible();
});

test("an upcoming recurring task can change its future schedule without moving completed tasks", async ({ page, request }) => {
  await createAndSignIn(page, request, `lifeos-task-series-${crypto.randomUUID().slice(0, 8)}@example.test`);
  const upcoming = await page.evaluate(async () => {
    const send = async (url: string, method: string, data: unknown) => {
      const response = await fetch(url, { method, headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data) });
      if (!response.ok) throw new Error(`SETUP_FAILED:${url}:${response.status}`);
      return response.json();
    };
    const first = await send("/api/tasks", "POST", { title: "Monthly review", dueDate: "2026-01-31",
      recurrence: { calendar: "gregorian", frequency: "monthly", interval: 1, weekdays: [],
        monthEndPolicy: "last-day", untilDate: "2026-05-31" }, operationId: crypto.randomUUID() });
    await send(`/api/tasks/${first.id}`, "PATCH", { status: "done", expectedVersion: first.version,
      operationId: crypto.randomUUID() });
    const response = await fetch("/api/tasks?status=open");
    if (!response.ok) throw new Error(`SETUP_LIST_FAILED:${response.status}`);
    const list = await response.json() as { items: { id: string; dueDate: string; recurrenceId: string }[] };
    const next = list.items.find((item) => item.recurrenceId === first.recurrenceId);
    if (!next || next.dueDate !== "2026-02-28") throw new Error("NEXT_TASK_MISSING");
    return next;
  });
  await page.goto(`/en/tasks/${upcoming.id}`);
  await expect(page.getByRole("heading", { name: "Edit future repeat schedule" })).toBeVisible();
  await expect(page.locator("#task-date")).toBeDisabled();
  await page.getByLabel("Next due date (Gregorian)").fill("2026-03-31");
  await chooseOption(page, page.getByLabel("Recurrence calendar"), "gregorian");
  await chooseOption(page, page.getByLabel("Frequency"), "monthly");
  await page.getByLabel("Repeat interval").fill("1");
  await chooseOption(page, page.getByLabel("Missing month day"), "last-day");
  await page.getByRole("button", { name: "Save future schedule" }).click();
  await expect(page.getByText("Future schedule saved; completed tasks kept their dates.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Next due date (Gregorian)")).toHaveValue("2026-03-31");
  await page.goto(`/fa/tasks/${upcoming.id}`);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { name: "ویرایش برنامهٔ تکرار آینده" })).toBeVisible();
  const result = await page.evaluate(async (id) => {
    const task = await (await fetch(`/api/tasks/${id}`)).json() as { version: number; recurrenceId: string };
    const response = await fetch(`/api/tasks/${id}`, { method: "PATCH",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "done",
        expectedVersion: task.version, operationId: crypto.randomUUID() }) });
    if (!response.ok) throw new Error(`COMPLETE_FAILED:${response.status}`);
    const open = await (await fetch("/api/tasks?status=open")).json() as {
      items: { dueDate: string; recurrenceId: string }[] };
    const done = await (await fetch("/api/tasks?status=done")).json() as {
      items: { dueDate: string; recurrenceId: string }[] };
    return { open: open.items.filter((item) => item.recurrenceId === task.recurrenceId)
      .map((item) => item.dueDate), done: done.items.filter((item) => item.recurrenceId === task.recurrenceId)
      .map((item) => item.dueDate).sort() };
  }, upcoming.id);
  expect(result).toEqual({ open: ["2026-04-30"], done: ["2026-01-31", "2026-03-31"] });
});

test("project tasks support checklist, subtasks, archive recovery and Persian status", async ({ page, request }) => {
  test.setTimeout(120000);
  await createAndSignIn(page, request, `lifeos-project-${crypto.randomUUID().slice(0, 8)}@example.test`);
  await page.setViewportSize({ width: 320, height: 720 });
  const projectTitle = `Project ${crypto.randomUUID().slice(0, 8)}`;
  const taskTitle = `Parent ${crypto.randomUUID().slice(0, 8)}`;
  const childTitle = `Child ${crypto.randomUUID().slice(0, 8)}`;
  await page.goto("/en/projects");
  await page.getByLabel("Project title").fill(projectTitle);
  await page.getByRole("button", { name: "Add project" }).click();
  await page.locator(".list-row").filter({ hasText: projectTitle }).click();
  await chooseOption(page, page.getByLabel("Status", { exact: true }), "paused");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByLabel("Task title").fill(taskTitle);
  await page.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByRole("button", { name: `Complete: ${taskTitle}` })).toBeVisible();
  await page.getByRole("button", { name: `Complete: ${taskTitle}` }).click();
  await expect(page.getByRole("button", { name: `Reopen: ${taskTitle}` })).toBeVisible();
  const taskLink = page.getByRole("link", { name: taskTitle });
  const taskId = (await taskLink.getAttribute("href"))?.split("/").at(-1);
  expect(taskId).toMatch(/^[0-9a-f]{24}$/);
  await taskLink.click();
  await page.getByLabel("New item").fill("Confirm draft");
  await page.getByRole("button", { name: "Add item" }).click();
  const checklistItem = page.getByRole("checkbox", { name: "Confirm draft" });
  await expect(checklistItem).toBeVisible();
  await checklistItem.click();
  await expect(checklistItem).toBeChecked();
  await page.getByLabel("Subtask title").fill(childTitle);
  await page.getByRole("button", { name: "Add subtask" }).click();
  await expect(page.getByRole("link", { name: childTitle })).toBeVisible();
  await page.goto(`/fa/tasks/${taskId}`);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("checkbox", { name: "Confirm draft" })).toBeChecked();
  await expect(page.getByRole("link", { name: childTitle })).toBeVisible();
  await page.getByRole("button", { name: "بایگانی", exact: true }).click();
  await page.getByRole("button", { name: "بازگردانی از بایگانی" }).click();
  await expect(page.getByRole("button", { name: "بایگانی", exact: true })).toBeVisible();
  await page.goto("/fa/projects");
  await expect(page.locator(".list-row").filter({ hasText: projectTitle }).locator("small")).toHaveText("مکث");
  await page.locator(".list-row").filter({ hasText: projectTitle }).click();
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "حذف پروژه" }).click();
  await expect(page.locator(".form-error")).toHaveText("پیش از حذف پروژه، کارهای آن را حذف یا به پروژهٔ دیگری منتقل کنید.");
  await page.goto("/fa/projects");
  const emptyTitle = `Empty ${crypto.randomUUID().slice(0, 8)}`;
  await page.getByLabel("عنوان پروژه").fill(emptyTitle);
  await page.getByRole("button", { name: "افزودن پروژه" }).click();
  await page.locator(".list-row").filter({ hasText: emptyTitle }).click();
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "حذف پروژه" }).click();
  await expect(page).toHaveURL(/\/fa\/projects$/);
  await expect(page.locator(".list-row").filter({ hasText: emptyTitle })).toHaveCount(0);
});

test("search filters include owned notes and files with tags, status and date ranges", async ({ page, request, baseURL }) => {
  const marker = `aurora-${crypto.randomUUID().slice(0, 8)}`;
  await createAndSignIn(page, request, `${marker}@example.test`);
  const headers = { Origin: baseURL! };
  const noteTitle = `${marker} search note`;
  const note = await page.request.post("/api/notes", { headers, data: {
    title: noteTitle, body: "A private search fixture", tags: ["sky"], operationId: crypto.randomUUID(),
  } });
  expect(note.status()).toBe(201);
  const png = await sharp({ create: { width: 16, height: 16, channels: 3,
    background: "#203050" } }).png().toBuffer();
  const filename = `${marker}-file.png`;
  const file = await page.request.post("/api/files", { headers, multipart: {
    operationId: crypto.randomUUID(), file: { name: filename, mimeType: "image/png", buffer: png },
  } });
  expect(file.status()).toBe(201);
  await page.goto("/en/search");
  await page.getByLabel("Search").fill(marker);
  await expect(page.getByText(noteTitle)).toBeVisible();
  await expect(page.getByText(filename)).toBeVisible();
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  await expect(page.getByText(noteTitle)).toBeVisible();
  await expect(page.getByText(filename)).toHaveCount(0);
  await page.getByLabel("Tag").fill("sky");
  await expect(page.getByText(noteTitle)).toBeVisible();
  expect((await (await page.request.get(`/api/search?${new URLSearchParams({ q: marker,
    type: "note", tag: "sky", from: "2000-01-01", through: "2099-12-31" })}`)).json() as {
    count: number }).count).toBe(1);
  await page.getByLabel("Tag").fill("not-sky");
  await expect(page.getByText(noteTitle)).toHaveCount(0);
  expect((await (await page.request.get(`/api/search?q=${marker}&type=note&tag=not-sky`)).json()).count).toBe(0);
  await page.getByLabel("Tag").fill("");
  await chooseOption(page, page.getByLabel("Status"), "open");
  await expect(page.getByText(noteTitle)).toHaveCount(0);
  expect((await (await page.request.get(`/api/search?q=${marker}&type=note&status=open`)).json()).count).toBe(0);
  await chooseOption(page, page.getByLabel("Status"), "");
  await page.getByLabel("From date").fill("2099-01-01");
  await expect(page.getByText(noteTitle)).toHaveCount(0);
  expect((await (await page.request.get(`/api/search?q=${marker}&type=note&from=2099-01-01`)).json()).count).toBe(0);
  await page.getByLabel("From date").fill("");
  await page.getByRole("button", { name: "Files", exact: true }).click();
  await expect(page.getByText(filename)).toBeVisible();
  await page.reload();
  await page.getByLabel("Search").fill(marker);
  await expect(page.getByText(filename)).toBeVisible();
});

test("personal records appear in owned search with previews and stable pagination", async ({ page, request, baseURL }) => {
  test.setTimeout(120000);
  const marker = `record-${crypto.randomUUID().slice(0, 8)}`;
  await createAndSignIn(page, request, `${marker}@example.test`);
  const headers = { Origin: baseURL! };
  const collectionResponse = await page.request.post("/api/collections", { headers, data: {
    name: "Reading records", fields: [{ key: "topic", label: "Topic", type: "text",
      required: true, options: [], retired: false }], operationId: crypto.randomUUID(),
  } });
  expect(collectionResponse.status()).toBe(201);
  const collection = await collectionResponse.json() as { value: { id: string } };
  const ids: string[] = [];
  for (let index = 0; index < 51; index++) {
    const response = await page.request.post(`/api/collections/${collection.value.id}/records`, { headers, data: {
      title: `${marker} entry ${index}`, values: { topic: `Sky ${index}` }, operationId: crypto.randomUUID(),
    } });
    expect(response.status()).toBe(201);
    ids.push((await response.json() as { value: { id: string } }).value.id);
  }
  const persian = await page.request.post(`/api/collections/${collection.value.id}/records`, { headers, data: {
    title: "دفتر یک ۱۲۳", values: { topic: "کتاب" }, operationId: crypto.randomUUID(),
  } });
  expect(persian.status()).toBe(201);
  const persianId = (await persian.json() as { value: { id: string } }).value.id;

  let cursor: string | null = null;
  const found: string[] = [];
  do {
    const params = new URLSearchParams({ q: marker, type: "record", limit: "20" });
    if (cursor) params.set("cursor", cursor);
    const response = await page.request.get(`/api/search?${params}`);
    expect(response.status()).toBe(200);
    const result = await response.json() as { count: number; nextCursor: string | null;
      items: { id: string; type: string; preview: string }[] };
    expect(result.count).toBe(51);
    expect(result.items.length).toBeLessThanOrEqual(20);
    expect(result.items.every((item) => item.type === "record" && item.preview.startsWith("Topic: Sky"))).toBe(true);
    found.push(...result.items.map((item) => item.id));
    cursor = result.nextCursor;
  } while (cursor);
  expect(found.length).toBe(51);
  expect(new Set(found)).toEqual(new Set(ids));

  const normalized = await page.request.get(`/api/search?${new URLSearchParams({ q: "دفتر يک 123", type: "record" })}`);
  expect(normalized.status()).toBe(200);
  expect((await normalized.json() as { items: { id: string }[] }).items.map((item) => item.id)).toContain(persianId);
  expect((await (await page.request.get(`/api/search?${new URLSearchParams({ q: marker, type: "record", from: "2099-01-01" })}`))
    .json() as { count: number }).count).toBe(0);

  await page.goto("/en/search");
  await page.getByLabel("Search").fill(marker);
  await page.getByRole("button", { name: "Records", exact: true }).click();
  await expect(page.getByText(`${marker} entry 50`)).toBeVisible();
  await page.getByRole("button", { name: "Load more" }).click();
  await page.getByRole("button", { name: "Load more" }).click();
  await expect(page.getByText(`${marker} entry 0`)).toBeVisible();
  await expect(page.getByText("Topic: Sky 0")).toBeVisible();
  await page.getByRole("link", { name: new RegExp(`${marker} entry 0`) }).click();
  await expect(page).toHaveURL(new RegExp(`/collections/records/${ids[0]}$`));
  await expect(page.getByRole("heading", { name: `${marker} entry 0` })).toBeVisible();
});

test.describe("collection builder browser flow", () => {
test.use({ serviceWorkers: "block" });
test("schema fields filter records, retirement preserves values, and an approved series draws a chart", async ({ page, request }) => {
  const marker = `collection-${crypto.randomUUID().slice(0, 8)}`;
  await createAndSignIn(page, request, `${marker}@example.test`);
  await page.goto("/en/collections");
  await page.getByLabel("Collection name").fill(marker);
  await page.getByLabel("Field key").fill("status");
  await page.getByLabel("Label", { exact: true }).fill("Reading status");
  await chooseOption(page, page.getByLabel("Type", { exact: true }), "status");
  await page.getByLabel("Comma-separated options").fill("open,done");
  await page.getByRole("button", { name: "Add field" }).click();
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByRole("link", { name: new RegExp(marker) }).click();
  await expect(page.getByRole("heading", { name: marker })).toBeVisible();

  await page.getByLabel("Title", { exact: true }).fill("Morning book");
  await chooseOption(page, page.getByLabel("Reading status"), "open");
  await page.getByRole("button", { name: "Save record" }).click();
  await expect(page.getByRole("link", { name: /Morning book/ })).toBeVisible();
  await page.getByLabel("Title", { exact: true }).fill("Evening book");
  await chooseOption(page, page.getByLabel("Reading status"), "done");
  await page.getByRole("button", { name: "Save record" }).click();
  await expect(page.getByRole("link", { name: /Evening book/ })).toBeVisible();
  await chooseOption(page, page.getByLabel("Filter by field"), "status");
  await chooseOption(page, page.getByLabel("Filter value"), "open");
  await expect(page.getByRole("link", { name: /Morning book/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Evening book/ })).toHaveCount(0);
  const collectionId = new URL(page.url()).pathname.split("/").at(-1)!;
  const invalid = await page.request.get(`/api/collections/${collectionId}/records?field=unknown&value=open`);
  expect(invalid.status()).toBe(400);

  await page.getByRole("button", { name: "Retire" }).click();
  await page.getByRole("button", { name: "Preview impact" }).click();
  await expect(page.getByText(/Affected records: 2/)).toBeVisible();
  await page.getByRole("button", { name: "Apply schema" }).click();
  await expect(page.getByText(/Schema saved; old values were retained/)).toBeVisible();
  await expect(page.getByLabel("Filter by field")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Morning book/ })).toBeVisible();
  await page.getByRole("link", { name: /Morning book/ }).click();
  await page.getByText("Retired field data").click();
  await expect(page.getByText("Reading status: open")).toBeVisible();
  await page.reload();
  await page.getByText("Retired field data").click();
  await expect(page.getByText("Reading status: open")).toBeVisible();

  await page.route(/\/api\/api-widgets\/[0-9a-f]{24}$/, async (route) => {
    await route.fulfill({ json: { status: "cached", value: ["10", "12", "9"] } });
  });
  await page.goto("/en/collections");
  await page.getByLabel("Name", { exact: true }).fill("Forecast trend");
  await chooseOption(page, page.getByLabel("Data path"), "daily.temperature_2m_max");
  await expect(page.getByLabel("Display").locator("option[value=number]")).toHaveCount(0);
  await chooseOption(page, page.getByLabel("Display"), "chart");
  await page.getByRole("button", { name: "Create widget" }).click();
  await expect(page.getByRole("img", { name: "Trend chart" })).toBeVisible();
  await page.goto("/fa/collections");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { name: "مجموعه‌های شخصی" })).toBeVisible();
});
});

test("calendar date controls move by day and week on a narrow touch viewport", async ({ page, request }) => {
  await createAndSignIn(page, request, `lifeos-calendar-${crypto.randomUUID().slice(0, 8)}@example.test`);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/en/calendar");
  const date = page.getByLabel("Date", { exact: true });
  const today = localDate(new Date(), "Asia/Tehran");
  await expect(date).toHaveValue(today);
  const controls = page.getByRole("group", { name: "Change date" });
  await controls.getByRole("button", { name: "Next" }).click();
  await expect(date).toHaveValue(dateMinusDays(today, -1));
  await controls.getByRole("button", { name: "Previous" }).click();
  await expect(date).toHaveValue(today);
  await chooseOption(page, page.getByLabel("View"), "week");
  await controls.getByRole("button", { name: "Next" }).click();
  await expect(date).toHaveValue(dateMinusDays(today, -7));
  await controls.getByRole("button", { name: "Today" }).click();
  await expect(date).toHaveValue(today);
});

test("themed date, time and choice controls keep form values and show inline validation", async ({ page, request }, testInfo) => {
  await createAndSignIn(page, request, `lifeos-glass-controls-${crypto.randomUUID().slice(0, 8)}@example.test`);
  await page.goto("/en/calendar");
  const date = page.locator("#calendar-date");
  await expect(date).toHaveAttribute("type", "text");
  await date.locator("..").getByRole("button", { name: "Choose date" }).click();
  const dateDialog = page.getByRole("dialog", { name: "Choose date" });
  await expect(dateDialog).toBeVisible();
  const pickerBounds = await dateDialog.boundingBox();
  const viewport = page.viewportSize();
  expect(pickerBounds).not.toBeNull();
  expect(viewport).not.toBeNull();
  expect(pickerBounds!.y).toBeGreaterThanOrEqual(0);
  expect(pickerBounds!.y + pickerBounds!.height).toBeLessThanOrEqual(viewport!.height + 1);
  await expect.poll(() => dateDialog.evaluate((element) => Number(getComputedStyle(
    element.closest(".glass-popover")!).opacity))).toBeGreaterThan(0.95);
  if (testInfo.project.name === "mobile-webkit" && process.env.LIFEOS_QA_SCREENSHOTS_DIR) {
    await mkdir(process.env.LIFEOS_QA_SCREENSHOTS_DIR, { recursive: true });
    await page.screenshot({ path: join(process.env.LIFEOS_QA_SCREENSHOTS_DIR, "mobile-webkit-glass-date-picker.png") });
  }
  const day = dateDialog.locator("button[data-date]").first();
  const chosenDate = await day.getAttribute("data-date");
  await day.click();
  await expect(date).toHaveValue(chosenDate!);

  const view = page.locator("#calendar-view");
  await view.locator("..").getByRole("combobox").click();
  await page.getByRole("option", { name: "Week" }).click();
  await expect(view).toHaveValue("week");
  const viewTrigger = view.locator("..").getByRole("combobox");
  await viewTrigger.focus();
  await expect(viewTrigger).toBeFocused();
  await viewTrigger.press("ArrowDown");
  await expect(page.getByRole("option", { name: "Month" })).toHaveAttribute("data-active", "true");
  await viewTrigger.press("Enter");
  await expect(view).toHaveValue("month");
  await page.getByRole("checkbox", { name: "All day" }).uncheck();
  const time = page.locator("#event-time");
  await time.locator("..").getByRole("button", { name: "Choose time" }).click();
  const timeDialog = page.getByRole("dialog", { name: "Choose time" });
  await timeDialog.getByRole("group", { name: "Hour" }).getByRole("button", { name: "09" }).click();
  await timeDialog.getByRole("group", { name: "Minute" }).getByRole("button", { name: "30" }).click();
  await expect(time).toHaveValue("09:30");

  await page.getByRole("button", { name: "Add event" }).click();
  await expect(page.locator("#event-title + .field-error")).toHaveText("This field is required.");
  await page.locator("#event-title").fill("A personal event");
  await expect(page.locator("#event-title + .field-error")).toHaveCount(0);
  await page.locator("#event-start").fill("2026-02-31");
  await page.getByRole("button", { name: "Add event" }).click();
  await expect(page.locator(".glass-temporal:has(#event-start) + .field-error")).toContainText("valid date");
  await page.locator("#event-start").fill("2026-03-21");
  await expect(page.locator(".glass-temporal:has(#event-start) + .field-error")).toHaveCount(0);
});

test("themed local date and time control creates a valid reminder value", async ({ page, request }) => {
  await createAndSignIn(page, request, `lifeos-glass-reminder-${crypto.randomUUID().slice(0, 8)}@example.test`);
  await page.goto("/en/notifications");
  const due = page.locator("#reminder-due");
  await expect(due).toHaveAttribute("type", "text");
  await due.locator("..").getByRole("button", { name: "Choose date and time" }).click();
  const panel = page.getByRole("dialog", { name: "Choose date and time" });
  await expect(panel).toBeVisible();
  await panel.getByRole("button", { name: "Choose date", exact: true }).click();
  const datePanel = page.getByRole("dialog", { name: "Choose date", exact: true });
  const day = datePanel.locator("button[data-date]").first();
  const chosenDate = await day.getAttribute("data-date");
  await day.click();
  await panel.getByRole("button", { name: "Choose time", exact: true }).click();
  const timePanel = page.getByRole("dialog", { name: "Choose time", exact: true });
  await timePanel.getByRole("group", { name: "Hour" }).getByRole("button", { name: "10" }).click();
  await timePanel.getByRole("group", { name: "Minute" }).getByRole("button", { name: "15" }).click();
  await panel.getByRole("button", { name: "Done" }).click();
  await expect(due).toHaveValue(`${chosenDate}T10:15`);
  await due.fill("۲۰۲۶-۰۳-۲۱T۱۰:۱۵");
  await expect(due).toHaveValue("2026-03-21T10:15");
});

test("custom theme palette accepts valid hex colors and rejects invalid ones inline", async ({ page, request }, testInfo) => {
  await createAndSignIn(page, request, `lifeos-glass-theme-${crypto.randomUUID().slice(0, 8)}@example.test`);
  await page.goto("/en/settings");
  const accent = page.locator(".color-field").nth(4);
  await accent.getByRole("button").click();
  const palette = page.getByRole("dialog", { name: "Accent" });
  await expect(palette).toBeVisible();
  await expect.poll(() => palette.evaluate((element) => Number(getComputedStyle(
    element.closest(".glass-popover")!).opacity))).toBeGreaterThan(0.95);
  if (testInfo.project.name === "mobile-webkit" && process.env.LIFEOS_QA_SCREENSHOTS_DIR) {
    await mkdir(process.env.LIFEOS_QA_SCREENSHOTS_DIR, { recursive: true });
    await page.screenshot({ path: join(process.env.LIFEOS_QA_SCREENSHOTS_DIR, "mobile-webkit-glass-color-palette.png") });
  }
  await palette.getByLabel("Custom hex color").fill("#zzzzzz");
  await expect(palette.getByRole("alert")).toContainText("six digit hex color");
  await expect(palette.getByRole("button", { name: "Apply" })).toBeDisabled();
  await palette.getByRole("button", { name: "#70d9ec" }).click();
  await expect(accent.locator("code")).toHaveText("#70d9ec");
});

test.describe("official Persian calendar source", () => {
test.use({ serviceWorkers: "block" });
test("official Persian calendar occasions appear on selected days without hiding personal plans", async ({ page, request }, testInfo) => {
  await createAndSignIn(page, request, `lifeos-calendar-holiday-${crypto.randomUUID().slice(0, 8)}@example.test`);
  const days = [
    { date: "2026-03-21", shamsiDate: "1405/01/01", isHoliday: true, description: "عید سعید فطر" },
    { date: "2026-03-25", shamsiDate: "1405/01/05", isHoliday: false, description: null },
  ];
  let unavailable = false;
  let intercepted = 0;
  await page.route(/\/api\/calendar\/holidays\?/, async (route) => {
    intercepted += 1;
    await route.fulfill({ status: unavailable ? 503 : 200, contentType: "application/json",
      body: JSON.stringify(unavailable ? { error: "HOLIDAYS_UNAVAILABLE" } : { days }) });
  });
  await page.goto("/fa/calendar");
  const date = page.getByLabel("تاریخ", { exact: true });
  await expect(date).toBeEnabled();
  await date.fill("2026-03-21");
  const grid = page.getByRole("group", { name: "روزهای تقویم" });
  const firstDay = grid.locator('[data-date="2026-03-21"]');
  await expect(firstDay).toHaveAttribute("aria-pressed", "true");
  await expect(firstDay).toHaveClass(/holiday/);
  await firstDay.click();
  await expect.poll(() => page.locator("#calendar-selected-details").evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return bounds.top >= 0 && bounds.bottom < window.innerHeight - 60;
  })).toBe(true);
  await expect(page.getByText("عید سعید فطر", { exact: true })).toBeVisible();
  await expect(page.getByText("تعطیل رسمی", { exact: true })).toBeVisible();
  if (testInfo.project.name === "mobile-webkit" && process.env.LIFEOS_QA_SCREENSHOTS_DIR) {
    await mkdir(process.env.LIFEOS_QA_SCREENSHOTS_DIR, { recursive: true });
    await page.screenshot({ path: join(process.env.LIFEOS_QA_SCREENSHOTS_DIR, "mobile-webkit-persian-calendar-holiday.png") });
  }
  const personalTitle = `Personal plan ${crypto.randomUUID().slice(0, 8)}`;
  await page.locator("#event-title").fill(personalTitle);
  await page.locator("#event-start").fill("2026-03-21");
  await page.getByRole("button", { name: "افزودن رویداد" }).click();
  await expect(page.locator("#calendar-selected-details").getByRole("link", { name: personalTitle })).toBeVisible();
  await grid.locator('[data-date="2026-03-25"]').click();
  await expect(page.getByText("در داده‌های این منبع مناسبتی برای این روز ثبت نشده است.")).toBeVisible();
  await expect(page.locator("#calendar-selected-details").getByRole("link", { name: personalTitle })).toHaveCount(0);
  unavailable = true;
  await date.fill("2026-05-01");
  await expect(page.getByRole("alert").filter({ hasText: "مناسبت‌ها فعلاً در دسترس نیستند" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "برنامهٔ من" })).toBeVisible();
  unavailable = false;
  await page.goto("/en/calendar");
  const englishDate = page.getByLabel("Date", { exact: true });
  await expect(englishDate).toBeEnabled();
  await englishDate.fill("2026-03-21");
  await expect(page.getByRole("heading", { name: "Official occasion" })).toBeVisible();
  await expect(page.locator('.calendar-occasion-text[lang="fa"][dir="rtl"]')).toHaveText("عید سعید فطر");
  const invalid = await page.request.get("/api/calendar/holidays?from=2026-03-21&through=2026-06-01");
  expect(invalid.status()).toBe(400);
  expect(intercepted).toBeGreaterThan(2);
});
});

test("calendar occurrence and whole-series edits refresh the bilingual editor", async ({ page, request, baseURL }) => {
  test.setTimeout(120000);
  await createAndSignIn(page, request, `lifeos-calendar-series-${crypto.randomUUID().slice(0, 8)}@example.test`);
  const today = localDate(new Date(), "Asia/Tehran");
  const title = `Calendar series ${crypto.randomUUID().slice(0, 8)}`;
  const created = await page.request.post("/api/calendar/events", { headers: { Origin: baseURL! }, data: {
    title, allDay: true, startDate: dateMinusDays(today, -1), endDate: null,
    localTime: null, durationMinutes: null, timezone: "Asia/Tehran",
    recurrence: { calendar: "gregorian", frequency: "daily", interval: 1,
      weekdays: [], monthEndPolicy: "skip", untilDate: dateMinusDays(today, -16) },
    operationId: crypto.randomUUID(),
  } });
  expect(created.status()).toBe(201);
  const event = await created.json() as { id: string };
  await page.goto(`/en/calendar/events/${event.id}`);
  const saveSeries = page.getByRole("button", { name: "Save series" });
  await expect(saveSeries).toBeEnabled();
  await expect(page.getByRole("button", { name: "Save occurrence" })).toHaveCount(16);
  await page.getByLabel("Occurrence title").first().fill("One special occurrence");
  await page.getByRole("button", { name: "Save occurrence" }).first().click();
  await page.reload();
  await expect(page.getByLabel("Occurrence title").first()).toHaveValue("One special occurrence");
  await page.getByLabel("Title", { exact: true }).fill(`${title} updated`);
  await chooseOption(page, page.getByLabel("Repeat"), "weekly");
  await saveSeries.click();
  await expect(page.getByRole("heading", { name: `${title} updated` })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save occurrence" })).toHaveCount(3);
  await expect(page.getByLabel("Occurrence title").first()).toHaveValue("");
  await page.goto(`/fa/calendar/events/${event.id}`);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("button", { name: "ذخیرهٔ این نوبت" })).toHaveCount(3);
});

test("an automation rule persists, runs from a completed task and stays private", async ({ browser, page, request, baseURL }) => {
  test.setTimeout(120000);
  const marker = `automation-${crypto.randomUUID().slice(0, 8)}`;
  await createAndSignIn(page, request, `${marker}-a@example.test`);
  await page.goto("/en/automations");
  await page.getByLabel("Name", { exact: true }).fill(marker);
  await page.getByLabel("Action title").fill(`${marker} notice`);
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.getByText("Ready to run")).toBeVisible();
  await page.getByRole("button", { name: "Save rule" }).click();
  await expect(page.getByText(marker, { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText(marker, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Disable", exact: true }).click();
  await expect(page.getByRole("button", { name: "Enable", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Enable", exact: true }).click();
  await expect(page.getByRole("button", { name: "Disable", exact: true })).toBeVisible();
  const headers = { Origin: baseURL! };
  const taskResponse = await page.request.post("/api/tasks", { headers, data: {
    title: `${marker} source task`, operationId: crypto.randomUUID(),
  } });
  expect(taskResponse.status()).toBe(201);
  const task = await taskResponse.json() as { id: string; version: number };
  const done = await page.request.patch(`/api/tasks/${task.id}`, { headers, data: {
    status: "done", expectedVersion: task.version, operationId: crypto.randomUUID(),
  } });
  expect(done.status()).toBe(200);
  await expect.poll(async () => {
    const result = await (await page.request.get("/api/automations")).json() as {
      rules: { id: string; name: string }[]; runs: { ruleId: string; status: string }[] };
    const id = result.rules.find((rule) => rule.name === marker)?.id;
    return result.runs.some((run) => run.ruleId === id && run.status === "done");
  }, { timeout: 30000 }).toBe(true);
  const notifications = await (await page.request.get("/api/notifications")).json() as {
    items: { title: string }[] };
  expect(notifications.items.filter((item) => item.title === `${marker} notice`)).toHaveLength(1);
  await page.getByRole("button", { name: "Refresh history" }).click();
  await expect(page.getByText("done · OK")).toBeVisible();

  const secondContext = await browser.newContext();
  try {
    const second = await secondContext.newPage();
    await createAndSignIn(second, request, `${marker}-b@example.test`);
    const other = await (await second.request.get("/api/automations")).json() as {
      rules: { name: string }[]; runs: unknown[] };
    expect(other.rules.some((rule) => rule.name === marker)).toBe(false);
    expect(other.runs).toHaveLength(0);
  } finally { await secondContext.close(); }
  await page.goto("/fa/automations");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { name: "اتوماسیون" })).toBeVisible();
  await expect(page.getByText(marker, { exact: true })).toBeVisible();
});

test.describe("market provider browser request", () => {
test.use({ serviceWorkers: "block" });
test("market view attributes public rates and labels stale data in both directions", async ({ page, request }) => {
  await createAndSignIn(page, request, `lifeos-market-${crypto.randomUUID().slice(0, 8)}@example.test`);
  let state: "live" | "stale" = "live";
  const timestamp = new Date().toISOString();
  await page.route("**/api/market", async (route) => route.fulfill({ status: 200,
    contentType: "application/json", body: JSON.stringify({ state, provider: "nerkhara",
      watchlist: ["usd", "gold_18", "usdt"], alerts: [], history: [],
      quotes: [{ symbol: "usd", value: "100", unit: "IRT / USD", market: "free-market",
        provider: "nerkhara", providerStatus: state, sourceTimestamp: timestamp, fetchedAt: timestamp }],
    }) }));
  await page.goto("/en/market");
  await expect(page.getByRole("link", { name: "NerkhAra" })).toHaveAttribute("href", "https://nerkhara.com");
  const liveRefresh = page.waitForResponse((response) => response.url().endsWith("/api/market"));
  await page.getByRole("button", { name: "Refresh" }).click();
  expect((await liveRefresh).status()).toBe(200);
  const usdRow = page.locator(".list-row").filter({ hasText: "Free-market USD" }).first();
  await expect(usdRow).toContainText("100 IRT / USD");
  await expect(usdRow).toContainText("Source time:");
  state = "stale";
  const staleRefresh = page.waitForResponse((response) => response.url().endsWith("/api/market"));
  await page.getByRole("button", { name: "Refresh" }).click();
  expect((await staleRefresh).status()).toBe(200);
  await expect(page.getByText("Stale data; do not use for trading.")).toBeVisible();
  await expect(usdRow).toContainText("stale");
  await page.goto("/fa/market");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("link", { name: "NerkhAra" })).toHaveAttribute("href", "https://nerkhara.com");
});
});

test("wishlist purchase links its receipt and expense, then corrects at the source", async ({ page, request }) => {
  await createAndSignIn(page, request, `lifeos-shopping-${crypto.randomUUID().slice(0, 8)}@example.test`);
  const accountId = await page.evaluate(async () => {
    const send = async (url: string, data: unknown) => {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data) });
      if (!response.ok) throw new Error(`SETUP_FAILED:${url}:${response.status}`);
      return response.json() as Promise<{ id: string }>;
    };
    const account = await send("/api/finance/accounts", { name: "Shopping wallet", currency: "IRT",
      openingBalance: "1000", operationId: crypto.randomUUID() });
    await send("/api/shopping", { title: "Groceries", currency: "IRT", kind: "shopping",
      operationId: crypto.randomUUID() });
    const wishlist = await send("/api/shopping", { title: "Wishes", currency: "IRT", kind: "wishlist",
      operationId: crypto.randomUUID() });
    await send(`/api/shopping/${wishlist.id}/items`, { title: "Rice", quantity: "1", unit: "bag",
      estimate: "200", priority: "normal", operationId: crypto.randomUUID() });
    return account.id;
  });
  await page.goto("/en/shopping");
  await page.getByRole("button", { name: "Move to shopping" }).click();
  await expect(page.getByText("Wish moved to the shopping list.")).toBeVisible();
  await page.getByLabel("Actual price for Rice").fill("200");
  await chooseOption(page, page.getByLabel("Payment account for Rice"), accountId);
  await page.getByRole("button", { name: "Record purchase" }).click();
  await expect(page.getByText("Purchase recorded.")).toBeVisible();
  const png = await sharp({ create: { width: 8, height: 8, channels: 3,
    background: "#203050" } }).png().toBuffer();
  await page.getByRole("button", { name: "Add receipt" }).click();
  await page.locator("#private-file-picker").setInputFiles({ name: "receipt.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByText("Receipt attached to purchase.")).toBeVisible();
  const receiptHref = await page.getByRole("link", { name: "View receipt" }).getAttribute("href");
  expect(receiptHref).toMatch(/^\/en\/files\/[a-f0-9]{24}$/);
  await page.goto(receiptHref!);
  await expect(page.getByRole("link", { name: "Rice" })).toHaveAttribute("href", /\/en\/shopping#shopping-item-/);
  await expect(page.getByRole("link", { name: "Shopping" })).toHaveAttribute("href", /\/en\/finance#transaction-/);
  await page.goto("/en/finance");
  await expect(page.getByRole("link", { name: "View receipt" })).toHaveAttribute("href", receiptHref!);
  await page.goto("/en/shopping");
  await page.getByRole("button", { name: "Correct purchase" }).click();
  await page.getByLabel("Corrected amount for Rice").fill("80");
  await page.getByLabel("Correction reason for Rice").fill("Wrong price");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(page.getByText("Purchase and linked expense corrected.")).toBeVisible();
  const corrected = await (await page.request.get("/api/finance/accounts")).json() as {
    accounts: { id: string; balance: string }[]; transactions: { kind: string; reversedAt: string | null }[] };
  expect(corrected.accounts.find((account) => account.id === accountId)?.balance).toBe("920");
  expect(corrected.transactions.filter((transaction) => transaction.kind === "expense" && !transaction.reversedAt)).toHaveLength(1);
  expect(corrected.transactions.find((transaction) => transaction.kind === "expense" && !transaction.reversedAt))
    .toMatchObject({ receiptFileId: receiptHref!.split("/").at(-1) });
  await page.getByRole("button", { name: "Correct purchase" }).click();
  await page.getByLabel("Correction reason for Rice").fill("Returned item");
  await page.getByRole("button", { name: "Undo purchase" }).click();
  await expect(page.getByText("Purchase and linked expense reversed.")).toBeVisible();
  const undone = await (await page.request.get("/api/finance/accounts")).json() as {
    accounts: { id: string; balance: string }[]; transactions: { kind: string; reversedAt: string | null }[] };
  expect(undone.accounts.find((account) => account.id === accountId)?.balance).toBe("1000");
  expect(undone.transactions.filter((transaction) => transaction.kind === "expense" && !transaction.reversedAt)).toHaveLength(0);
});

test("trade correction updates past cost, current holdings and the cash ledger", async ({ page, request }) => {
  await createAndSignIn(page, request, `lifeos-trade-${crypto.randomUUID().slice(0, 8)}@example.test`);
  const accountId = await page.evaluate(async () => {
    const send = async (url: string, data: unknown) => {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data) });
      if (!response.ok) throw new Error(`SETUP_FAILED:${url}:${response.status}`);
      return response.json() as Promise<{ id: string }>;
    };
    const account = await send("/api/finance/accounts", { name: "Trade wallet", currency: "IRT",
      openingBalance: "1000", operationId: crypto.randomUUID() });
    const instrument = await send("/api/assets/instruments", { symbol: "QA_GOLD", name: "QA gold",
      unit: "gram", currency: "IRT", precision: 3, operationId: crypto.randomUUID() });
    const occurredAt = new Date().toISOString();
    const base = { instrumentId: instrument.id, accountId: account.id, referencePrice: null,
      fee: "0", counterparty: null, occurredAt, settlementDueAt: null };
    await send("/api/assets/trades", { ...base, side: "buy", quantity: "2", executedPrice: "100",
      operationId: crypto.randomUUID() });
    await send("/api/assets/trades", { ...base, side: "sell", quantity: "1", executedPrice: "150",
      operationId: crypto.randomUUID() });
    return account.id;
  });
  await page.goto("/en/assets");
  const buyRow = page.locator(".list-row").filter({ hasText: "Buy ·QA_GOLD" });
  await buyRow.getByRole("button", { name: "Add receipt" }).click();
  const png = await sharp({ create: { width: 8, height: 8, channels: 3,
    background: "#203050" } }).png().toBuffer();
  await page.locator("#private-file-picker").setInputFiles({ name: "trade-receipt.png",
    mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByText("Receipt attached to trade.")).toBeVisible();
  const receiptHref = await buyRow.getByRole("link", { name: "View receipt" }).getAttribute("href");
  expect(receiptHref).toMatch(/^\/en\/files\/[a-f0-9]{24}$/);
  await page.goto(receiptHref!);
  await expect(page.getByRole("link", { name: "Trade" })).toHaveAttribute("href", /\/en\/assets#trade-/);
  await expect(page.getByRole("link", { name: "Asset QA_GOLD" })).toHaveAttribute("href", /\/en\/finance#transaction-/);
  await page.goto("/en/assets");
  await buyRow.getByRole("button", { name: "Correct trade" }).click();
  const form = buyRow.locator("form");
  await chooseOption(page, form.getByLabel("Side"), "sell");
  await form.getByLabel("Correction reason").fill("Wrong direction");
  await form.getByRole("button", { name: "Save trade correction" }).click();
  await expect(page.locator(".form-error")).toContainText("INSUFFICIENT_HOLDINGS");
  await chooseOption(page, form.getByLabel("Side"), "buy");
  await form.getByLabel("Unit price").fill("120");
  await form.getByLabel("Correction reason").fill("Actual price was higher");
  await form.getByRole("button", { name: "Save trade correction" }).click();
  await expect(page.getByText("Trade, holdings and recorded settlements corrected.")).toBeVisible();
  const holding = page.getByRole("heading", { name: "Holdings and profit" }).locator("..");
  await expect(holding).toContainText("Average cost: 120");
  await expect(holding).toContainText("Realized profit: 30");
  const finance = await (await page.request.get("/api/finance/accounts")).json() as {
    accounts: { id: string; balance: string }[];
    transactions: { kind: string; amount: string; reversedAt: string | null }[] };
  expect(finance.accounts.find((account) => account.id === accountId)?.balance).toBe("910");
  expect(finance.transactions.filter((transaction) => transaction.kind === "asset-purchase" &&
    !transaction.reversedAt).map((transaction) => transaction.amount)).toEqual(["240"]);
  await page.goto("/en/finance");
  await expect(page.getByRole("link", { name: "View receipt" })).toHaveAttribute("href", receiptHref!);
  await page.goto("/fa/assets");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByText("میانگین خرید")).toBeVisible();
});

test("a manually settled trade records partial cash without changing its executed position", async ({ page, request }) => {
  await createAndSignIn(page, request, `lifeos-trade-settlement-${crypto.randomUUID().slice(0, 8)}@example.test`);
  const accountId = await page.evaluate(async () => {
    const send = async (url: string, data: unknown) => {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data) });
      if (!response.ok) throw new Error(`SETUP_FAILED:${url}:${response.status}`);
      return response.json() as Promise<{ id: string }>;
    };
    const account = await send("/api/finance/accounts", { name: "Settlement wallet", currency: "IRT",
      openingBalance: "1000", operationId: crypto.randomUUID() });
    await send("/api/assets/instruments", { symbol: "MANUAL_AU", name: "Manual gold", unit: "gram",
      currency: "IRT", precision: 3, operationId: crypto.randomUUID() });
    return account.id;
  });
  await page.goto("/en/assets");
  await chooseOption(page, page.getByLabel("Asset", { exact: true }), { label: "Manual gold (IRT)" });
  await chooseOption(page, page.getByLabel("Cash account", { exact: true }), accountId);
  await page.getByLabel("Quantity", { exact: true }).fill("2");
  await page.getByLabel("Price per unit").fill("100");
  await chooseOption(page, page.getByLabel("Cash settlement"), "manual");
  await page.getByRole("button", { name: "Record trade" }).click();
  await expect(page.getByText("Trade recorded; record each cash settlement separately.")).toBeVisible();
  const row = page.locator('[id^="trade-"]').filter({ hasText: "MANUAL_AU" });
  await expect(row).toContainText(/Remaining:\s*200/);
  const balance = async () => {
    const finance = await (await page.request.get("/api/finance/accounts")).json() as {
      accounts: { id: string; balance: string }[] };
    return finance.accounts.find((account) => account.id === accountId)?.balance;
  };
  expect(await balance()).toBe("1000");
  await row.getByLabel("New settlement amount").fill("50");
  await row.getByRole("button", { name: "Record settlement" }).click();
  await expect(row).toContainText(/Remaining:\s*150/);
  expect(await balance()).toBe("950");
  await row.getByRole("button", { name: "Correct trade" }).click();
  await row.getByLabel("Unit price").fill("120");
  await row.getByLabel("Correction reason").fill("Actual unit price was higher");
  await row.getByRole("button", { name: "Save trade correction" }).click();
  await expect(page.getByText("Trade, holdings and recorded settlements corrected.")).toBeVisible();
  await expect(row).toContainText(/Remaining:\s*190/);
  expect(await balance()).toBe("950");
  await row.getByLabel("New settlement amount").fill("190");
  await row.getByRole("button", { name: "Record settlement" }).click();
  await expect(row).toContainText(/Remaining:\s*0/);
  expect(await balance()).toBe("760");
  await page.goto("/fa/assets");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator('[id^="trade-"]').filter({ hasText: "MANUAL_AU" }))
    .toContainText(/باقی‌مانده:\s*0/);
});

test("a monthly subscription can extend its schedule without duplicating earlier due dates", async ({ page, request }) => {
  await createAndSignIn(page, request, `lifeos-renew-${crypto.randomUUID().slice(0, 8)}@example.test`);
  await page.evaluate(async () => {
    const response = await fetch("/api/obligations", { method: "POST",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        kind: "subscription", title: "Monthly service", currency: "IRT", amount: "10",
        counterparty: null, firstDueDate: "2026-01-31", frequency: "monthly",
        calendar: "gregorian", monthEndPolicy: "last-day", untilDate: "2026-02-28",
        operationId: crypto.randomUUID(),
      }) });
    if (!response.ok) throw new Error(`SETUP_FAILED:${response.status}`);
  });
  await page.goto("/en/obligations");
  const card = page.locator(".content-card").filter({ has: page.getByRole("heading", { name: "Monthly service" }) });
  await expect(card).toContainText("2026-01-31");
  await expect(card).toContainText("2026-02-28");
  await card.getByLabel("Renew schedule through (Gregorian)").fill("2026-04-30");
  await card.getByRole("button", { name: "Renew schedule" }).click();
  await expect(page.getByText("Schedule renewed and new due dates created.")).toBeVisible();
  await expect(card).toContainText("2026-03-31");
  await expect(card).toContainText("2026-04-30");
  await page.reload();
  await expect(card.locator(".list-row")).toHaveCount(4);
  await page.goto("/fa/obligations");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByLabel("تمدید برنامه تا (میلادی)")).toBeVisible();
  await expect(page.locator(".content-card").filter({ has: page.getByRole("heading", { name: "Monthly service" }) }))
    .toContainText("2026-04-30");
});

test("a corrected obligation payment reopens its due date and restores the cash balance", async ({ page, request }) => {
  await createAndSignIn(page, request, `lifeos-payment-${crypto.randomUUID().slice(0, 8)}@example.test`);
  const accountId = await page.evaluate(async () => {
    const send = async (url: string, data: unknown) => {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data) });
      if (!response.ok) throw new Error(`SETUP_FAILED:${url}:${response.status}`);
      return response.json() as Promise<{ id: string }>;
    };
    const account = await send("/api/finance/accounts", { name: "Bill wallet", currency: "IRT",
      openingBalance: "1000", operationId: crypto.randomUUID() });
    await send("/api/obligations", { kind: "bill", title: "Water bill", currency: "IRT", amount: "100",
      counterparty: "Utility", firstDueDate: "2026-12-15", frequency: "once", calendar: "gregorian",
      monthEndPolicy: "last-day", untilDate: null, operationId: crypto.randomUUID() });
    return account.id;
  });
  await page.goto("/en/obligations");
  const dueRow = page.locator(".list-row").filter({ hasText: "2026-12-15" }).first();
  await page.getByLabel("Payment interest 2026-12-15").fill("5");
  await page.getByLabel("Payment fee 2026-12-15").fill("2");
  await chooseOption(page, page.getByLabel("Payment account 2026-12-15"), accountId);
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText("Payment and cash entry recorded.")).toBeVisible();
  await expect(dueRow).toContainText(/Remaining:\s*0 IRT/);
  await page.getByRole("button", { name: "Add receipt" }).click();
  const png = await sharp({ create: { width: 8, height: 8, channels: 3,
    background: "#203050" } }).png().toBuffer();
  await page.locator("#private-file-picker").setInputFiles({ name: "bill-receipt.png",
    mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByText("Receipt attached to payment.")).toBeVisible();
  const receiptHref = await page.getByRole("link", { name: "View receipt" }).getAttribute("href");
  expect(receiptHref).toMatch(/^\/en\/files\/[a-f0-9]{24}$/);
  await page.goto(receiptHref!);
  await expect(page.getByRole("link", { name: "payment" })).toHaveAttribute("href", /\/en\/obligations#payment-/);
  await expect(page.getByRole("link", { name: "Water bill" })).toHaveAttribute("href", /\/en\/finance#transaction-/);
  await page.goto("/en/obligations");
  await page.getByRole("button", { name: "Correct payment" }).click();
  await page.getByLabel("Corrected payment amount").fill("40");
  await page.getByLabel("Corrected payment interest").fill("3");
  await page.getByLabel("Payment correction reason").fill("Original payment amount was wrong");
  await page.getByRole("button", { name: "Save payment correction" }).click();
  await expect(page.getByText("Payment and balance corrected.")).toBeVisible();
  await expect(dueRow).toContainText(/Remaining:\s*60 IRT/);
  const afterCorrection = await (await page.request.get("/api/finance/accounts")).json() as {
    accounts: { id: string; balance: string }[];
    transactions: { kind: string; amount: string; reversedAt: string | null }[] };
  expect(afterCorrection.accounts.find((account) => account.id === accountId)?.balance).toBe("955");
  expect(afterCorrection.transactions.filter((transaction) => transaction.kind === "expense" &&
    !transaction.reversedAt)).toHaveLength(1);
  expect(afterCorrection.transactions.find((transaction) => transaction.kind === "expense" &&
    !transaction.reversedAt)?.amount).toBe("45");
  await page.goto("/en/finance");
  await expect(page.getByRole("link", { name: "View receipt" })).toHaveAttribute("href", receiptHref!);
  await expect(page.getByRole("link", { name: "View payment" }).first())
    .toHaveAttribute("href", /\/en\/obligations#payment-/);
  await page.goto("/en/obligations");
  await page.reload();
  await expect(dueRow).toContainText(/Remaining:\s*60 IRT/);
  await page.getByRole("button", { name: "Correct payment" }).click();
  await page.getByLabel("Payment correction reason").fill("Payment was never made");
  await page.getByRole("button", { name: "Void payment" }).click();
  await expect(page.getByText("Payment voided.")).toBeVisible();
  await expect(dueRow).toContainText(/Remaining:\s*100 IRT/);
  const afterVoid = await (await page.request.get("/api/finance/accounts")).json() as {
    accounts: { id: string; balance: string }[];
    transactions: { kind: string; reversedAt: string | null }[] };
  expect(afterVoid.accounts.find((account) => account.id === accountId)?.balance).toBe("1000");
  expect(afterVoid.transactions.filter((transaction) => transaction.kind === "expense" &&
    !transaction.reversedAt)).toHaveLength(0);
  await page.goto("/fa/obligations");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator(".list-row").filter({ hasText: "2026-12-15" }).first())
    .toContainText(/باقی‌مانده:\s*100 IRT/);
});

test("account report keeps currencies and transfers separate in both directions", async ({ page, request }) => {
  await createAndSignIn(page, request, `lifeos-report-${crypto.randomUUID().slice(0, 8)}@example.test`);
  const [firstId, secondId] = await page.evaluate(async () => {
    const send = async (url: string, data: unknown) => {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data) });
      if (!response.ok) throw new Error(`SETUP_FAILED:${url}:${response.status}`);
      return response.json() as Promise<{ id: string }>;
    };
    const first = await send("/api/finance/accounts", { name: "Report wallet", currency: "IRT",
      openingBalance: "1000", operationId: crypto.randomUUID() });
    const second = await send("/api/finance/accounts", { name: "Transfer wallet", currency: "IRT",
      openingBalance: "500", operationId: crypto.randomUUID() });
    const occurredAt = "2026-12-10T12:00:00.000Z";
    for (const [kind, amount, category, destinationAccountId] of [
      ["income", "100", "Salary", null], ["expense", "30", "Food", null],
      ["transfer", "20", "transfer", second.id],
    ] as const) await send("/api/finance/transactions", { kind, amount, category,
      accountId: first.id, destinationAccountId, occurredAt, sourceRef: null,
      operationId: crypto.randomUUID() });
    return [first.id, second.id];
  });
  await page.goto("/en/finance");
  const report = page.getByRole("heading", { name: "Account period report" }).locator("..");
  await chooseOption(page, report.getByLabel("Account"), firstId);
  await report.getByLabel("From date").fill("2026-12-10");
  await report.getByLabel("Through date").fill("2026-12-10");
  await report.getByRole("button", { name: "Show report" }).click();
  await expect(report).toContainText("1050 IRT");
  await expect(report).toContainText("Opening balance");
  await expect(report).toContainText("100 IRT");
  await expect(report).toContainText("30 IRT");
  await expect(report).toContainText("20 IRT");
  await expect(report.getByRole("progressbar", { name: "Food: 30 IRT" })).toBeVisible();
  await chooseOption(page, report.getByLabel("Account"), secondId);
  await report.getByRole("button", { name: "Show report" }).click();
  await expect(report).toContainText("520 IRT");
  await expect(report).toContainText("Transfers in");
  await expect(report).toContainText("No expenses in this period.");
  await page.reload();
  const reloadedReport = page.getByRole("heading", { name: "Account period report" }).locator("..");
  await reloadedReport.getByLabel("From date").fill("2026-12-10");
  await reloadedReport.getByLabel("Through date").fill("2026-12-10");
  await reloadedReport.getByRole("button", { name: "Show report" }).click();
  await expect(page.getByRole("heading", { name: "Account period report" }).locator(".."))
    .toContainText("1050 IRT");
  await page.goto("/fa/finance");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  const faReport = page.getByRole("heading", { name: "گزارش دوره‌ای حساب" }).locator("..");
  await faReport.getByLabel("از تاریخ").fill("2026-12-10");
  await faReport.getByLabel("تا تاریخ").fill("2026-12-10");
  await faReport.getByRole("button", { name: "نمایش گزارش" }).click();
  await expect(faReport).toContainText("ماندهٔ پایان بازه");
  await expect(faReport).toContainText("1050 IRT");
});

test("mode schedule persists its local time and can be disabled or removed", async ({ page, request }) => {
  await createAndSignIn(page, request, `lifeos-schedule-${crypto.randomUUID().slice(0, 8)}@example.test`);
  await page.goto("/en/modes");
  const schedules = page.getByRole("heading", { name: "Mode schedules" }).locator("..");
  await chooseOption(page, schedules.getByLabel("Mode", { exact: true }), "work");
  await schedules.getByLabel("Local time").fill("09:30");
  await schedules.getByLabel("Monday").check();
  await schedules.getByRole("button", { name: "Save schedule" }).click();
  await expect(schedules.locator(".list-row")).toHaveCount(1);
  await expect(schedules.locator(".list-row")).toContainText("09:30");
  await expect(schedules.locator(".list-row")).toContainText("Monday");
  await expect(schedules.locator(".list-row")).toContainText("Enabled");
  await page.reload();
  const persisted = page.getByRole("heading", { name: "Mode schedules" }).locator("..");
  await expect(persisted.locator(".list-row")).toContainText("09:30");
  await persisted.getByRole("button", { name: "Disable" }).click();
  await expect(persisted.locator(".list-row")).toContainText("Disabled");
  await persisted.getByRole("button", { name: "Enable" }).click();
  await expect(persisted.locator(".list-row")).toContainText("Enabled");
  await persisted.getByRole("button", { name: "Delete schedule" }).click();
  await expect(persisted.getByText("No schedules yet.")).toBeVisible();
  await page.goto("/fa/modes");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { name: "زمان‌بندی حالت‌ها" })).toBeVisible();
});
