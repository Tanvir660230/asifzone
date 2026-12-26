import { test, expect } from "@playwright/test";

// A list's search reaches the address bar a moment after typing. Next drops a page change that is still loading when the
// address is rewritten, so opening a result straight after typing did nothing. Slowing the page change makes it certain.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";

test("a product opened right after typing a search opens, and Back keeps the search", async ({ page }) => {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/);

  await page.goto("/admin/products");
  const edit = page.getByRole("button", { name: /^Edit / }).or(page.locator('a[href$="/edit"]:visible')).first();
  await expect(edit).toBeVisible({ timeout: 30_000 });
  await page.route(/\/admin\/products\/[^/?]+\/edit\?.*_rsc=/, async (route) => {
    await new Promise((r) => setTimeout(r, 1_200));
    await route.continue();
  });
  await page.getByPlaceholder(/search/i).first().fill("a");
  await edit.click();
  await expect(page).toHaveURL(/\/admin\/products\/.+\/edit/, { timeout: 20_000 });
  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/products\?q=a$/);
});
