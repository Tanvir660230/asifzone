import { test, expect, type Page } from "@playwright/test";

// Rules (ERP redesign 2026-12-17): start a rule from a ready-made one, see last month's count, save it, turn it off,
// delete it. The running itself is covered by the API's automation.integration.test.ts.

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

  const row = page.getByTestId("rule-list").getByRole("listitem").filter({ hasText: name });
  await expect(row).toBeVisible();
  await expect(row).toContainText("An order becomes delivered");
  await row.getByRole("switch", { name: `${name} on` }).click();
  await expect(row.getByText("Off", { exact: true })).toBeVisible();

  await row.getByRole("button", { name: new RegExp(name) }).click();
  await page.getByRole("button", { name: "Delete rule" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: name }).filter({ has: page.getByRole("switch") })).toHaveCount(0);
  expect(crashes).toEqual([]);
});

test("a waiting rule: an order still not confirmed after some hours (ERP OS W7)", async ({ page }) => {
  test.setTimeout(180_000);
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message.split("\n")[0]!));
  page.on("dialog", (d) => d.accept());
  await login(page);
  await page.goto("/admin/settings/rules", NAV);
  await expect(page.getByRole("heading", { level: 1, name: "Rules" })).toBeVisible({ timeout: 60_000 });

  await page.getByRole("button", { name: /Not confirmed in 4 hours/ }).click();
  const name = `E2E waits ${Date.now()}`;
  await page.getByLabel("Name", { exact: true }).fill(name);
  // The editor reads as one flow: When → Only if → Then.
  await expect(page.getByTestId("rule-flow-step")).toHaveCount(3);
  await expect(page.getByLabel("This happens")).toHaveValue("WAITING");
  await expect(page.getByLabel("Still")).toHaveValue("PENDING");
  await expect(page.getByLabel("After")).toHaveValue("4");
  await expect(page.getByText(/that waited that long/)).toBeVisible({ timeout: 30_000 });
  // Not confirmed yet: a hold fits. Once the order is shipped it does not.
  await expect(page.getByLabel("Action 1").locator("option", { hasText: "Hold for a follow-up" })).toHaveCount(1);
  await page.getByLabel("Still").selectOption("SHIPPED");
  await expect(page.getByLabel("Action 1").locator("option", { hasText: "Hold for a follow-up" })).toHaveCount(0);
  await page.getByLabel("Still").selectOption("PENDING");
  await page.getByLabel("After").selectOption("6");
  await page.getByRole("button", { name: "Add rule" }).click();

  const row = page.getByTestId("rule-list").getByRole("listitem").filter({ hasText: name });
  await expect(row).toContainText("An order is still not confirmed after 6 hours");
  await row.getByRole("button", { name: new RegExp(name) }).click();
  await expect(page.getByLabel("After")).toHaveValue("6");
  await page.getByRole("button", { name: "Delete rule" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: name }).filter({ has: page.getByRole("switch") })).toHaveCount(0);
  expect(crashes).toEqual([]);
});

test("a rule that waits for a payment, counts pieces and puts on one of the store's tags", async ({ page }) => {
  test.setTimeout(180_000);
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message.split("\n")[0]!));
  page.on("dialog", (d) => d.accept());
  const tag = { id: "e2e-rule-tag", name: "E2E paid", colour: "green", usedOn: "orders", hidden: false };
  await page.route("**/api/own-tags", (r) => (r.request().method() === "GET" ? r.fulfill({ json: { tags: [tag], version: "e2e" } }) : r.continue()));
  await login(page);
  await page.goto("/admin/settings/rules", NAV);
  await page.getByRole("button", { name: /Customer paid/ }).click({ timeout: 60_000 });
  await expect(page.getByLabel("This happens")).toHaveValue("PAID");
  await expect(page.getByLabel("New status")).toHaveCount(0);
  await page.getByLabel("Pieces at least").fill("10");
  await expect(page.getByText(/Last 30 days: it would have run on \d+ of \d+ orders/)).toBeVisible({ timeout: 30_000 });

  await page.getByLabel("Action 1", { exact: true }).selectOption("tag");
  await expect(page.getByRole("button", { name: "Add rule" })).toBeDisabled();
  await page.getByLabel("Tag what").selectOption("customer");
  await expect(page.getByText("Make a tag first in")).toBeVisible(); // this one is for orders only
  await page.getByLabel("Tag what").selectOption("order");
  await page.getByLabel("Which tag").selectOption({ label: "E2E paid" });
  const sent = page.waitForRequest((r) => r.url().endsWith("/api/automation/rules") && r.method() === "POST");
  await page.route("**/api/automation/rules", (r) => (r.request().method() === "POST" ? r.fulfill({ status: 201, json: { rule: {} } }) : r.continue()));
  await page.getByRole("button", { name: "Add rule" }).click();
  expect((await sent).postDataJSON()).toMatchObject({ trigger: "PAID", statusTo: null, afterHours: null, conditions: { minPieces: 10 }, actions: [{ type: "tag", on: "order", tagId: "e2e-rule-tag" }] });
  await expect(page.getByText("it runs on the next payment")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  expect(crashes).toEqual([]);
});

test("a rule can text the customer: fill-ins, how it reads and how many SMS it is", async ({ page }) => {
  test.setTimeout(180_000);
  await login(page);
  await page.goto("/admin/settings/rules", NAV);
  await page.getByRole("button", { name: /Parcel out 5 days/ }).click({ timeout: 60_000 });
  const step = page.getByLabel("Action 1", { exact: true });
  await expect(step.locator("option", { hasText: "Send the customer an SMS" })).toHaveCount(1, { timeout: 20_000 });
  await step.selectOption("sms");
  await expect(page.getByRole("button", { name: "Add rule" })).toBeDisabled();
  await page.getByLabel("SMS text").fill("Order");
  await page.getByRole("button", { name: "Order number" }).click();
  await expect(page.getByLabel("SMS text")).toHaveValue("Order {orderNumber}");
  await expect(page.getByTestId("rule-sms-example")).toHaveText("Order AB12CD");
  await expect(page.getByTestId("rule-sms-length")).toContainText("12 letters, 1 SMS each");
  await page.getByLabel("SMS text").fill("আপনার পার্সেল পথে আছে। ".repeat(4));
  await expect(page.getByTestId("rule-sms-length")).toContainText("2 SMS each");
  // One SMS a rule: a second step doesn't offer it.
  await page.getByRole("button", { name: "Add a step" }).click();
  await expect(page.getByLabel("Action 2", { exact: true }).locator("option", { hasText: "Send the customer an SMS" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add rule" })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOT) { await page.getByLabel("SMS text").scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOT}/sms-${page.viewportSize()!.width}.png` }); }
});
