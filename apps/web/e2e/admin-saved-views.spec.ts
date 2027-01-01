import { test, expect, type Page } from "@playwright/test";

// Saved views (docs/SAVED_VIEWS.md): save a filter, open the list with it, change it, rename it, delete it.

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

test("Customers: a filter becomes a view, the page opens with it, and it can be changed and deleted", async ({ page, isMobile }) => {
  test.skip(isMobile, "both projects share one login; a default view set here would change the other's page");
  test.setTimeout(150_000);
  await login(page);
  await page.goto("/admin/customers", NAV);
  const name = `E2E view ${Date.now() % 100_000}`;
  await page.getByRole("button", { name: "No orders", exact: true }).click();
  await expect(page).toHaveURL(/f\.quick=noOrders/);
  await page.getByRole("button", { name: "Save view" }).click();
  await page.getByLabel("Name this view").fill(name);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const view = page.getByRole("button", { name, exact: true });
  await expect(view).toHaveAttribute("aria-pressed", "true", { timeout: 15_000 });

  const menu = page.getByRole("button", { name: `Options for view ${name}` });
  await menu.click();
  const saved = page.waitForResponse((res) => res.url().includes("/list-preferences/customers") && res.request().method() === "PUT");
  await page.getByRole("menuitem", { name: "Open first" }).click();
  await saved;
  await page.goto("/admin/customers", NAV);
  await expect(page).toHaveURL(/f\.quick=noOrders/, { timeout: 30_000 });
  // A link with its own filters is left alone.
  await page.goto("/admin/customers?f.tag=NEW", NAV);
  await expect(page.getByTestId("saved-view").first()).toBeVisible({ timeout: 30_000 });
  await expect(page).not.toHaveURL(/f\.quick/);

  await page.getByTestId("saved-view").filter({ hasText: name }).getByRole("button").first().click();
  await page.getByRole("button", { name: "Ordered in 30 days", exact: true }).click();
  await page.getByRole("button", { name: `Update “${name}”` }).click();
  await expect(menu).toBeVisible({ timeout: 15_000 });
  await menu.click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).last().click();
  await expect(page.getByTestId("saved-view").filter({ hasText: name })).toHaveCount(0, { timeout: 15_000 });
});

test("Stock: a filter is saved as a view and opens again", async ({ page, isMobile }) => {
  test.skip(isMobile, "both projects share one login and its views");
  test.setTimeout(120_000);
  await login(page);
  await page.goto("/admin/stock", NAV);
  const name = `E2E stock ${Date.now() % 100_000}`;
  await page.getByTestId("stock-filter-OK").click();
  await expect(page).toHaveURL(/status=OK/);
  await page.getByRole("button", { name: "Save view" }).click();
  await page.getByLabel("Name this view").fill(name);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const view = page.getByRole("button", { name, exact: true });
  await expect(view).toHaveAttribute("aria-pressed", "true", { timeout: 15_000 });

  await page.getByTestId("stock-filter-ALL").click();
  await expect(page).not.toHaveURL(/status=/);
  await view.click();
  await expect(page).toHaveURL(/status=OK/);

  await page.getByRole("button", { name: `Options for view ${name}` }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).last().click();
  await expect(page.getByTestId("saved-view").filter({ hasText: name })).toHaveCount(0, { timeout: 15_000 });
});
