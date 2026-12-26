import { test, expect, type Page } from "@playwright/test";

// A long page has a way to jump (components/admin/jump-chips.tsx). Account mapping: a chip brings its section up under
// the pinned row, and the search box narrows the list. Read-only — it never changes a mapping.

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

test("Account mapping: a chip jumps to its section, and search narrows the list", async ({ page }) => {
  await login(page);
  await page.goto("/admin/finance/mappings");
  const chips = page.getByRole("navigation", { name: "Mapping sections" });
  await expect(chips).toBeVisible(NAV);
  const rows = page.locator('[data-testid^="mapping-"]');
  const total = await rows.count();
  expect(total).toBeGreaterThan(10);

  const chip = chips.getByRole("button", { name: /Owners' equity/ });
  await chip.click();
  await expect(chip).toHaveAttribute("aria-current", "true");
  // The heading sits just below the pinned chip row: on screen, and not hidden under it.
  await expect
    .poll(async () => {
      const heading = await page.locator("#map-equity").boundingBox();
      const row = await chips.boundingBox();
      return heading && row ? heading.y - (row.y + row.height) : -1;
    })
    .toBeGreaterThanOrEqual(0);
  await expect(page.locator("#map-equity")).toBeInViewport();

  await page.getByRole("searchbox", { name: "Find a mapping" }).fill("courier");
  await expect.poll(() => rows.count()).toBeLessThan(total);
  expect(await rows.count()).toBeGreaterThan(0);

  await page.getByRole("searchbox", { name: "Find a mapping" }).fill("no such entry");
  await expect(page.getByText("No mapping matches")).toBeVisible();
  await page.getByRole("button", { name: "Show all mappings" }).click();
  await expect.poll(() => rows.count()).toBe(total);
});
