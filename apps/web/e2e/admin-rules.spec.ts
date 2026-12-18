import { test, expect, type Page } from "@playwright/test";

// Rules (ERP redesign 2026-12-17): start a rule from a ready-made one, see last month's count, save it, turn it off,
// delete it. The running itself is covered by the API's automation.integration.test.ts.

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

test("a rule starts from a ready-made one, shows last month's count, and can be turned off and deleted", async ({ page }) => {
  test.setTimeout(180_000);
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message.split("\n")[0]!));
  page.on("dialog", (d) => d.accept());
  await login(page);
  await page.goto("/admin/settings/rules", NAV);
  await expect(page.getByRole("heading", { level: 1, name: "Rules" })).toBeVisible({ timeout: 60_000 });

  await page.getByRole("button", { name: /Thank after delivery/ }).click();
  const name = `E2E thank ${Date.now()}`;
  await page.getByLabel("Name", { exact: true }).fill(name);
  await expect(page.getByLabel("New status")).toHaveValue("DELIVERED");
  await expect(page.getByText(/Last 30 days: it would have run on \d+ of \d+ orders/)).toBeVisible({ timeout: 30_000 });
  // A status rule can't hold or pick who calls — those are for new orders.
  await expect(page.getByLabel("Action 1").locator("option", { hasText: "Hold for a follow-up" })).toHaveCount(0);
  await page.getByRole("button", { name: "Add rule" }).click();

  const row = page.getByRole("listitem").filter({ hasText: name });
  await expect(row).toBeVisible();
  await expect(row).toContainText("An order becomes delivered");
  await row.getByRole("switch", { name: `${name} on` }).click();
  await expect(row.getByText("Off", { exact: true })).toBeVisible();

  await row.getByRole("button", { name: new RegExp(name) }).click();
  await page.getByRole("button", { name: "Delete rule" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: name })).toHaveCount(0);
  expect(crashes).toEqual([]);
});
