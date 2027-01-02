import { test, expect, type Page } from "@playwright/test";

// Reports › Custom splits figures by the business questions too (size, colour, district, weekday, hour). Read-only.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const NAV = { timeout: 30_000 };

async function login(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/, NAV);
}

test("Custom report: the starter reports for size, district and weekday load a table split that way", async ({ page }) => {
  await login(page);
  for (const starter of ["Sizes: sold & returned", "Districts", "Day of the week"]) {
    await page.goto("/admin/analytics/custom");
    // A click before the page has woken up does nothing, so click until the report takes.
    await expect(async () => {
      await page.getByRole("tab", { name: starter, exact: true }).click();
      await expect(page.getByLabel("Split by")).toHaveValue(/size|district|weekday/, { timeout: 2_000 });
    }).toPass(NAV);
    // The result card counts its rows ("3 rows"); a phone draws the table without a header row, so the count is the sign.
    await expect(page.locator("main").getByText(/^\d+ rows?$/).or(page.locator("main p, main h3").filter({ hasText: /^(no |nothing)/i }).filter({ visible: true }).first())).toBeVisible(NAV);
    await expect(page.getByText(/couldn't|went wrong/i)).toHaveCount(0);
  }
});
