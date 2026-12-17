import { test, expect, type Page } from "@playwright/test";

// Orders audit (docs/ORDERS_AUDIT_2026-12-17.md): one-tap date ranges in Filters, the selection's total in the bulk bar,
// and only the visible layout built (table from 1280px, cards below). Read-only — nothing is changed.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";

async function login(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/);
}

const today = () => new Date().toLocaleDateString("en-CA");

test("Filters › Placed: Today sets both dates in one tap, and a second tap clears them", async ({ page }) => {
  await login(page);
  await page.goto("/admin/orders");
  await page.getByRole("button", { name: /^Filters/ }).click();
  const presets = page.getByTestId("orders-date-presets");
  await presets.getByRole("button", { name: "Today" }).click();
  await expect(page).toHaveURL(new RegExp(`from=${today()}.*to=${today()}|to=${today()}.*from=${today()}`));
  await expect(presets.getByRole("button", { name: "Today" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#f-date-from")).toHaveValue(today());
  await presets.getByRole("button", { name: "Today" }).click();
  await expect(page).not.toHaveURL(/from=/);
});

test("only the layout on screen is built, and a selection shows its total", async ({ page }) => {
  await login(page);
  await page.goto("/admin/orders");
  const wide = (page.viewportSize()?.width ?? 0) >= 1280;
  const rows = page.locator(wide ? '[data-testid="order-row"]' : '[data-testid="order-card"]');
  await expect(rows.first().or(page.getByText(/No orders/))).toBeVisible();
  // the other layout isn't in the page at all
  await expect(page.locator(wide ? '[data-testid="order-card"]' : '[data-testid="order-row"]')).toHaveCount(0);
  if (await rows.count()) {
    await rows.first().getByRole("checkbox").first().check();
    await expect(page.getByTestId("bulk-total")).toHaveText(/৳/);
  }
});
