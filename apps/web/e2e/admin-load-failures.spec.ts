import { test, expect, type Page } from "@playwright/test";

// A page whose data didn't arrive says so and can be tried again. It never looks as if there is simply nothing in it.

const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };
async function login(page: Page) {
  await page.goto("/admin/login", NAV);
  await page.getByLabel("Email").fill(process.env.SEED_ADMIN_EMAIL ?? "admin@example.com");
  await page.getByLabel("Password").fill(process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/, NAV);
}
const down = { status: 503, contentType: "application/json", body: JSON.stringify({ error: "The server is busy" }) };
const partNotice = /parts? of this page couldn't load/;

test("a list that failed says so, and Retry brings it back", async ({ page }) => {
  test.setTimeout(240_000);
  await login(page);
  const failing = /\/api\/v1\/purchasing\/suppliers(\?|$)/;
  await page.route(failing, (r) => r.fulfill(down));
  await page.goto("/admin/finance/suppliers", NAV);
  const notice = page.getByRole("main").getByRole("alert").filter({ hasText: partNotice });
  await expect(notice).toBeVisible({ timeout: 60_000 });
  await expect(notice).toContainText("The server is busy");
  await expect(page.getByText("No suppliers yet")).toHaveCount(0);
  await page.unroute(failing);
  await notice.getByRole("button", { name: "Retry" }).click();
  await expect(notice).toHaveCount(0, { timeout: 30_000 });
});

test("categories that failed are not called empty, and it is said once", async ({ page }) => {
  test.setTimeout(240_000);
  await login(page);
  await page.route(/\/api\/categories(\?|$)/, (r) => r.fulfill(down));
  await page.goto("/admin/categories", NAV);
  await expect(page.getByText("The categories couldn't load")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/No categories yet/)).toHaveCount(0);
  await expect(page.getByText(partNotice)).toHaveCount(0);
});

test("a menu badge that failed is not a part of the page", async ({ page }) => {
  test.setTimeout(240_000);
  await login(page);
  const badge = /\/api\/tasks\/due-count/;
  await page.route(badge, (r) => r.fulfill(down));
  let asked = 0;
  page.on("response", (r) => { if (badge.test(r.url())) asked += 1; });
  await page.goto("/admin/finance/suppliers", NAV);
  await expect.poll(() => asked, { timeout: 60_000 }).toBeGreaterThan(1);
  await expect(page.getByRole("heading", { name: "Suppliers", level: 1 })).toBeVisible();
  await expect(page.getByText(partNotice)).toHaveCount(0);
});

test("one customer: gone is said as gone, a failed load can be tried again", async ({ page }) => {
  test.setTimeout(240_000);
  await login(page);
  await page.goto("/admin/customers/not-a-customer", NAV);
  await expect(page.getByText("This customer isn't here")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("link", { name: "All customers" })).toBeVisible();
  await page.route(/\/api\/customers\/admin\/not-a-customer/, (r) => r.fulfill(down));
  await page.reload(NAV);
  await expect(page.getByText("The customer couldn't load")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("This customer isn't here")).toHaveCount(0);
  await page.unroute(/\/api\/customers\/admin\/not-a-customer/);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("This customer isn't here")).toBeVisible({ timeout: 30_000 });
});
