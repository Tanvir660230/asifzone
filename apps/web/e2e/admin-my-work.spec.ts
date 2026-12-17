import { test, expect, type Page } from "@playwright/test";

// ERP redesign (2026-12-17): My work — add a follow-up, see it under Today, tick it done, undo; and a follow-up added on
// an order shows on the order and in My work with a link back to the order.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const API = process.env.E2E_API_URL ?? "http://localhost:4000";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };

// "Today" is the store's day (the API ends it at 23:59 Asia/Dhaka) and the page groups by the browser's clock, as on
// the staff's own phones. The CI runner's browser is on UTC, which split the two between 00:00 and 06:00 Dhaka.
test.use({ timezoneId: "Asia/Dhaka" });

async function login(page: Page) {
  await page.goto("/admin/login", NAV);
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/, NAV);
}

test("My work: add a task for today, tick it done, undo", async ({ page }) => {
  test.setTimeout(180_000);
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message.split("\n")[0]!));
  await login(page);
  await page.goto("/admin/tasks", NAV);
  await expect(page.getByRole("heading", { level: 1, name: "My work" })).toBeVisible({ timeout: 60_000 });

  const title = `E2E call back ${Date.now()}`;
  await page.getByLabel("What needs doing").fill(title);
  await page.getByRole("button", { name: "Add", exact: true }).click();

  const today = page.locator("section", { has: page.getByRole("heading", { name: /^Today/ }) });
  const row = today.getByTestId("task-row").filter({ hasText: title });
  await expect(row).toBeVisible({ timeout: 30_000 });

  await row.getByRole("button", { name: `Mark "${title}" done` }).click();
  await expect(today.getByTestId("task-row").filter({ hasText: title })).toHaveCount(0, { timeout: 30_000 });
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("task-row").filter({ hasText: title }).first()).toBeVisible({ timeout: 30_000 });

  // Clean up: delete it from its menu.
  await page.getByRole("button", { name: `More for "${title}"` }).first().click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(page.getByTestId("task-row").filter({ hasText: title })).toHaveCount(0, { timeout: 30_000 });
  expect(crashes).toEqual([]);
});

test("a follow-up added on an order shows in My work and links back", async ({ page }) => {
  test.setTimeout(180_000);
  await login(page);
  // The signed-in browser's cookies reach the API: take the newest order.
  const res = await page.request.get(`${API}/api/orders?page=1&limit=1`);
  expect(res.ok()).toBeTruthy();
  const orderId = ((await res.json()) as { items: Array<{ id: string }> }).items[0]!.id;
  const href = `/admin/orders/${orderId}`;
  await page.goto(href, NAV);

  const card = page.getByTestId("record-tasks").first();
  await expect(card).toBeVisible({ timeout: 60_000 });
  await card.getByRole("button", { name: "Add" }).click();
  const title = `E2E order follow-up ${Date.now()}`;
  await card.getByLabel("What needs doing").fill(title);
  await card.getByRole("button", { name: "Add", exact: true }).click();
  await expect(card.getByTestId("task-row").filter({ hasText: title })).toBeVisible({ timeout: 30_000 });

  await page.goto("/admin/tasks", NAV);
  const row = page.getByTestId("task-row").filter({ hasText: title });
  await expect(row).toBeVisible({ timeout: 60_000 });
  await row.getByRole("link").first().click();
  await expect(page).toHaveURL(new RegExp(`/admin/orders/${orderId}`), NAV);

  await page.goto("/admin/tasks", NAV);
  await page.getByRole("button", { name: `More for "${title}"` }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(page.getByTestId("task-row").filter({ hasText: title })).toHaveCount(0, { timeout: 30_000 });
});

test("rarely used pages fold under More tools, and keep their tab while open", async ({ page }) => {
  test.setTimeout(180_000);
  await login(page);
  await page.goto("/admin/finance/purchase-orders", NAV);
  const tabs = page.getByRole("navigation", { name: "Buying" });
  await expect(tabs.getByRole("link", { name: "Purchase orders" })).toBeVisible({ timeout: 60_000 });
  await expect(tabs.getByRole("link", { name: "Landed costs" })).toHaveCount(0);
  await page.getByTestId("more-tools").click();
  await page.getByRole("menuitem", { name: "Landed costs" }).click();
  await expect(page).toHaveURL(/\/admin\/finance\/landed-costs/, NAV);
  await expect(page.getByRole("navigation", { name: "Buying" }).getByRole("link", { name: "Landed costs" })).toHaveAttribute("aria-current", "page", { timeout: 60_000 });
});
