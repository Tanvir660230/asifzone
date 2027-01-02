import { test, expect, type Page } from "@playwright/test";

// Settings › All rules (docs/ALL_RULES.md): a changed rule shows what it was at first, and goes back with one button. Puts its setting back.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const apiBase = process.env.E2E_API_URL ?? "http://localhost:4000";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };

async function login(page: Page) {
  await page.goto("/admin/login", NAV);
  await expect(async () => {
    await page.getByLabel("Email").fill(adminEmail);
    await page.getByLabel("Password").fill(adminPassword);
    await expect(page.getByLabel("Email")).toHaveValue(adminEmail, { timeout: 1_000 });
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/dashboard/, { timeout: 20_000 });
  }).toPass({ timeout: 90_000 });
}
async function save(page: Page, data: Record<string, unknown>) {
  const csrf = (await page.context().cookies()).find((c) => c.name === "csrf_token")?.value;
  const res = await page.request.patch(`${apiBase}/api/settings`, { data, headers: csrf ? { "X-CSRF-Token": csrf } : {} });
  expect(res.ok()).toBe(true);
}

test("a changed rule is found, shows its start and goes back", async ({ page, isMobile }) => {
  test.skip(isMobile, "both projects share one database; the phone layout is the next test");
  test.setTimeout(150_000);
  await login(page);
  const before = ((await (await page.request.get(`${apiBase}/api/settings`)).json()) as { settings: { exchangeItemBackDays: number } }).settings.exchangeItemBackDays;
  try {
    await save(page, { exchangeItemBackDays: 9 });
    await page.goto("/admin/settings?pane=allrules", NAV);
    const list = page.getByTestId("all-rules");
    await list.getByTestId("rules-changed").click({ timeout: 60_000 });
    await list.getByLabel("Find a rule").fill("exchanged item");
    const row = list.getByTestId("rule-exchangeItemBackDays");
    await expect(row).toContainText("9 days");
    await expect(row).toContainText("At first: 5 days · Changed by");

    await row.getByRole("button", { name: /^Put .* back$/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Put back" }).click();
    await expect(list.getByText("No rule like that")).toBeVisible();
    await list.getByRole("button", { name: "All", exact: true }).click();
    await expect(row).toContainText("5 days");

    // ── the rule opens at its own card ──
    await row.getByRole("link").click();
    await expect(page).toHaveURL(/pane=operations#settings-section-alerts/);
    await expect(page.locator("#settings-section-alerts")).toBeInViewport({ timeout: 30_000 });
    await expect(page.locator("#exchangeItemBackDays")).toHaveValue("5");
  } finally {
    await save(page, { exchangeItemBackDays: before });
  }
});

test("All rules fits a phone", async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 375, height: 800 });
  await login(page);
  await page.goto("/admin/settings?pane=allrules", NAV);
  await expect(page.getByTestId("rule-codEnabled")).toBeVisible({ timeout: 60_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
