import { test, expect, type Page } from "@playwright/test";

// Reports › Custom (ERP OS W8): a starter report runs through the metrics API; a report built here can be saved as a
// view and opened again; the test deletes what it saved.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };

async function login(page: Page) {
  await page.goto("/admin/login", NAV);
  // Retried: on a cold dev server the form can be filled before React hydrates it, and the values are dropped.
  await expect(async () => {
    await page.getByLabel("Email").fill(adminEmail);
    await page.getByLabel("Password").fill(adminPassword);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/dashboard/, { timeout: 15_000 });
  }).toPass({ timeout: 120_000 });
}

test("build, run and save a custom report", async ({ page }) => {
  test.setTimeout(180_000);
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message.split("\n")[0]!));
  await login(page);

  await page.goto("/admin/analytics/custom", NAV);
  await expect(page.getByTestId("custom-report-builder")).toBeVisible({ timeout: 60_000 });
  // The builder enables its controls once React has hydrated; clicks before that would go nowhere.
  await expect(page.locator("#add-figure")).toBeEnabled({ timeout: 60_000 });

  // A starter report: split by month → a table.
  await page.getByRole("tab", { name: "Sales by month" }).click();
  await expect(page.getByTestId("custom-report-figure")).toHaveCount(3, { timeout: 15_000 });
  await expect(page.getByTestId("custom-report-table").or(page.getByText("Nothing in this period"))).toBeVisible({ timeout: 60_000 });

  // Build one: two figures, totals, compared with before.
  await page.goto("/admin/analytics/custom", NAV);
  await expect(page.locator("#add-figure")).toBeEnabled({ timeout: 60_000 });
  await page.locator("#add-figure").selectOption("orders_placed");
  await page.locator("#add-figure").selectOption("orders_cancelled");
  await page.locator("#report-period").selectOption("last_30_days");
  await page.getByLabel("Compare with the period before").check();
  const totals = page.getByTestId("custom-report-totals");
  await expect(totals).toContainText("Orders placed", { timeout: 60_000 });
  // Compared: each figure says how it moved, or that the earlier period had nothing.
  await expect(totals).toContainText(/vs before|No earlier figure/);

  // Save it; it shows as a view, and deleting it removes it.
  const name = `E2E report ${Date.now() % 100000}`;
  await page.getByRole("button", { name: "Save view" }).click();
  await page.locator("#save-view-name").fill(name);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("tab", { name })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: `Delete view ${name}` }).click();
  await expect(page.getByRole("tab", { name })).toBeHidden({ timeout: 30_000 });
  expect(crashes).toEqual([]);
});
