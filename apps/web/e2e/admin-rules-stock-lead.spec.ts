import { test, expect, type Page } from "@playwright/test";

// Rules that are not about an order (docs/RULES.md): a product runs low, someone leaves without ordering. The running is
// covered by the API's automation-sweeps.integration.test.ts.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };

async function login(page: Page) {
  await page.goto("/admin/login", NAV);
  await expect(async () => {
    await page.getByLabel("Email").fill(adminEmail);
    await page.getByLabel("Password").fill(adminPassword);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/dashboard/, { timeout: 15_000 });
  }).toPass({ timeout: 120_000 });
}
const noSideways = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
const shot = async (page: Page, name: string) => {
  if (process.env.ADMIN_SHOTS) await page.screenshot({ path: `${process.env.ADMIN_SHOTS}/${name}-${page.viewportSize()!.width}.png` });
};

test("a stock rule and a left-without-ordering rule: only what fits is offered, and both can be saved", async ({ page }) => {
  test.setTimeout(180_000);
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message.split("\n")[0]!));
  page.on("dialog", (d) => d.accept());
  await login(page);
  await page.goto("/admin/settings/rules", NAV);
  await page.getByRole("button", { name: /^Running low/ }).click({ timeout: 60_000 });
  await expect(page.getByLabel("This happens")).toHaveValue("STOCK_LOW");
  await expect(page.getByLabel("Payment", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/Products ran low (once|\d+ times) in all/)).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("How low").selectOption("out");
  await expect(page.getByText(/Products sold out (once|\d+ times) in all/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel("Action 1", { exact: true }).locator("option")).toHaveText(["Add a task to My work", "Ring the bell"]);
  await shot(page, "rule-stock");

  // Another start keeps only the conditions that still fit it.
  await page.getByLabel("This happens").selectOption("LEAD_LEFT");
  await page.getByLabel(/Total at least/).fill("2500");
  await expect(page.getByText(/it would have run for \d+ of the \d+ people who left/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel("Delivery risk")).toHaveCount(0);
  await shot(page, "rule-lead");
  await noSideways(page);
  const name = `E2E left ${Date.now()}`;
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Add rule" }).click();
  const row = page.getByTestId("rule-list").getByRole("listitem").filter({ hasText: name });
  await expect(row).toContainText("Someone leaves without ordering");
  await expect(row).toContainText("2,500 or more");
  await noSideways(page);
  await row.getByRole("button", { name: new RegExp(name) }).click();
  await expect(page.getByLabel(/Total at least/)).toHaveValue("2500");
  await page.getByRole("button", { name: "Delete rule" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: name }).filter({ has: page.getByRole("switch") })).toHaveCount(0);
  expect(crashes).toEqual([]);
});

test("what a rule did links to the stock or the person, and one already done says so", async ({ page }) => {
  test.setTimeout(180_000);
  const run = (id: string, over: object) => ({ id, ruleId: "r", orderId: null, orderNumber: null, outcome: "DONE", createdAt: new Date().toISOString(), rule: { name: "My rule" }, ...over });
  await page.route("**/api/automation/runs**", (r) =>
    r.fulfill({
      json: {
        runs: [
          run("a", { subjectType: "PRODUCT", subjectId: "p1", subjectLabel: "Winter jacket", detail: ["M, Black: 4 left", "Task: Order more"] }),
          run("b", { subjectType: "LEAD", subjectId: "gone", subjectLabel: "Incomplete order, ৳3,200", detail: ["Task: Call"] }),
        ],
      },
    }),
  );
  await login(page);
  await page.goto("/admin/settings/rules", NAV);
  await expect(page.getByRole("link", { name: "Winter jacket" })).toHaveAttribute("href", "/admin/stock?q=Winter%20jacket", { timeout: 60_000 });
  await page.getByRole("link", { name: "Winter jacket" }).scrollIntoViewIfNeeded();
  await shot(page, "rule-log");
  await page.getByRole("link", { name: /Incomplete order/ }).click();
  await expect(page.getByText("No longer waiting for a call")).toBeVisible({ timeout: 60_000 });
  await shot(page, "lead-gone");
  await page.getByRole("button", { name: "Show everyone" }).click();
  await expect(page).not.toHaveURL(/open=/);
  await expect(page.getByText("No longer waiting for a call")).toHaveCount(0);
});
