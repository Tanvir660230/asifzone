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

  const chip = chips.getByRole("link", { name: /Owners' equity/ });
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

test("Page sections: a chip brings its section up under the pinned row", async ({ page }) => {
  await login(page);
  await page.goto("/admin/catalog/sections");
  const chips = page.getByRole("navigation", { name: "Sections" });
  await expect(chips).toBeVisible(NAV);
  const last = chips.getByRole("link").last();
  const id = (await last.getAttribute("href"))!.slice(1);
  await last.click();
  await expect(last).toHaveAttribute("aria-current", "true");
  await expect(page.locator(`[id="${id}"]`)).toBeInViewport();
  await expect
    .poll(async () => {
      const section = await page.locator(`[id="${id}"]`).boundingBox();
      const row = await chips.boundingBox();
      return section && row ? section.y - (row.y + row.height) : -1;
    })
    .toBeGreaterThanOrEqual(0);
  // The long chip row never widens the page: the section still fits the screen after the jump.
  const box = (await page.locator(`[id="${id}"]`).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test("Books health check: the filter shows one kind of result at a time", async ({ page }) => {
  await login(page);
  await page.goto("/admin/finance/checks");
  const filter = page.getByRole("group", { name: "Show checks" });
  await expect(filter).toBeVisible(NAV);
  const cards = page.locator(`[data-testid="check-list"] > *`);
  const total = await cards.count();
  expect(total).toBeGreaterThan(1);
  // The three counts add up: every check is in exactly one group.
  const numbers = await filter.getByRole("button").evaluateAll((els) => els.map((el) => Number(el.textContent!.match(/\d+$/)?.[0] ?? -1)));
  expect(numbers[1]! + numbers[2]! + numbers[3]!).toBe(total);
  for (const [i, name] of [/Need attention/, /Not run/, /Match/].entries()) {
    await filter.getByRole("button", { name }).click();
    await expect.poll(() => cards.count()).toBe(numbers[i + 1]);
  }
  await filter.getByRole("button", { name: /^All/ }).click();
  await expect.poll(() => cards.count()).toBe(total);
});

test("Activity log: the search box narrows the changes", async ({ page }) => {
  await login(page);
  await page.goto("/admin/finance/activity");
  const rows = page.getByTestId("audit-row");
  const box = page.getByRole("searchbox", { name: "Find a change" });
  await expect(rows.first().or(page.getByText("No changes yet"))).toBeVisible(NAV);
  test.skip((await rows.count()) === 0, "this database has no finance changes yet");
  const total = await rows.count();
  // The first rows action, as the page words it ("Journal · post"), typed back in finds that row.
  const what = (await rows.first().locator("td").nth(2).locator("span").first().innerText()).replace("·", " ");
  await box.fill(what);
  await expect.poll(async () => (await rows.count()) > 0 && (await rows.count()) <= total).toBe(true);
  await expect(rows.first()).toContainText(what.split(/\s+/)[0]!, { ignoreCase: true });

  await box.fill("zzz no such change");
  await expect(page.getByText("No change matches")).toBeVisible();
  await page.getByRole("button", { name: "Show all changes" }).click();
  await expect.poll(() => rows.count()).toBe(total);
});

test("Product fields: the search box finds a field by name", async ({ page }) => {
  await login(page);
  await page.goto("/admin/catalog/attributes");
  const box = page.getByRole("searchbox", { name: "Find a field" });
  await expect(box.or(page.getByText("No product fields yet"))).toBeVisible(NAV);
  test.skip(!(await box.isVisible()), "too few product fields in this database for the search box to show");
  await box.fill("zzz no such field");
  // The list draws its empty state twice (table and phone cards); one of them is on screen.
  const none = page.getByText("No field matches").filter({ visible: true });
  await expect(none).toHaveCount(1);
  await page.getByRole("button", { name: "Show all fields" }).filter({ visible: true }).click();
  await expect(none).toHaveCount(0);
  await expect(box).toHaveValue("");
});
