import { test, expect, type Page } from "@playwright/test";

// ERP OS W3: the owner turns the AI assistant off in Settings › Orders & delivery › Admin features. The menu drops it and
// the API refuses it; turning it back on restores both. The test leaves the switch as it found it.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };

async function login(page: Page) {
  await page.goto("/admin/login", NAV);
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/, NAV);
}

async function setAssistant(page: Page, on: boolean) {
  await page.goto("/admin/settings?pane=operations", NAV);
  const row = page.getByTestId("feature-ai-assistant");
  await expect(row).toBeVisible({ timeout: 60_000 });
  const sw = row.getByRole("switch", { name: "AI assistant" });
  if ((await sw.getAttribute("aria-checked")) === String(on)) return;
  await sw.click();
  const section = page.locator("#settings-section-features");
  await section.getByRole("button", { name: "Save changes" }).click();
  await expect(section.getByText("Up to date")).toBeVisible({ timeout: 30_000 });
}

test("the owner can switch the AI assistant off and on", async ({ page }) => {
  test.setTimeout(180_000);
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message.split("\n")[0]!));
  await login(page);
  const apiBase = process.env.E2E_API_URL ?? "http://localhost:4000";
  try {
    await setAssistant(page, false);
    const caps = await page.request.get(`${apiBase}/api/v1/admin/store-capabilities`);
    expect((await caps.json()).features).not.toContain("ai-assistant");
  } finally {
    await setAssistant(page, true);
  }
  const caps = await page.request.get(`${apiBase}/api/v1/admin/store-capabilities`);
  expect((await caps.json()).features).toContain("ai-assistant");
  expect(crashes).toEqual([]);
});
