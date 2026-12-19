import { test, expect, type Page } from "@playwright/test";

// Delivery zones › Recent changes (ERP OS W2): changing a zone's charge shows under Recent changes with the old and new
// value and who saved it, and "Put back" restores the old charge through the normal zone save. The test changes only the
// default zone's charge and leaves it as it found it.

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

test("a zone charge change shows in Recent changes and can be put back", async ({ page }) => {
  test.setTimeout(180_000);
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message.split("\n")[0]!));
  await login(page);

  await page.goto("/admin/settings/delivery-zones", NAV);
  const history = page.getByTestId("zone-history");
  await expect(history).toBeVisible({ timeout: 60_000 });

  // The default zone is listed last.
  const zoneRows = page.locator("ul.ui-card > li > button");
  await zoneRows.last().click();
  const fee = page.locator("#zone-fee");
  await expect(fee).toBeVisible({ timeout: 30_000 });
  const original = Number(await fee.inputValue());
  const changed = original + 3;
  await fee.fill(String(changed));
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(fee).toBeHidden({ timeout: 30_000 });

  const first = page.getByTestId("zone-history-item").first();
  await expect(first).not.toContainText("Restored", { timeout: 30_000 });
  await expect(first).toContainText("changed", { timeout: 30_000 });
  await expect(first).toContainText("Delivery charge");

  await first.getByTestId("zone-history-restore").click();
  await page.getByRole("dialog").getByRole("button", { name: "Put back", exact: true }).click();
  await expect(page.getByTestId("zone-history-item").first()).toContainText("Restored", { timeout: 30_000 });

  // The charge is the original again.
  await zoneRows.last().click();
  await expect(page.locator("#zone-fee")).toHaveValue(String(original), { timeout: 30_000 });
  expect(crashes).toEqual([]);
});

test("an SMS setting change shows in Recent changes and can be put back", async ({ page }) => {
  test.setTimeout(180_000);
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message.split("\n")[0]!));
  await login(page);

  await page.goto("/admin/sms-notifications", NAV);
  const toggle = page.getByTestId("review-request-toggle").getByRole("checkbox");
  await expect(toggle).toBeVisible({ timeout: 60_000 });
  const was = await toggle.isChecked();
  await toggle.click();
  await page.getByRole("button", { name: "Save settings" }).first().click();

  const first = page.getByTestId("sms-history-item").first();
  // The previous run's put-back ("Restored", same field) is on top until the list reloads: wait for the new change.
  await expect(first).not.toContainText("Restored", { timeout: 30_000 });
  await expect(first).toContainText("Review request", { timeout: 30_000 });
  await first.getByTestId("sms-history-restore").click();
  await page.getByRole("dialog").getByRole("button", { name: "Put back", exact: true }).click();
  await expect(page.getByTestId("sms-history-item").first()).toContainText("Restored", { timeout: 30_000 });
  await expect(toggle).toBeChecked({ checked: was, timeout: 30_000 });
  expect(crashes).toEqual([]);
});

test("an SKU prefix change shows in Recent changes and can be put back", async ({ page }) => {
  test.setTimeout(180_000);
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message.split("\n")[0]!));
  await login(page);

  await page.goto("/admin/catalog/sku", NAV);
  await expect(page.getByTestId("sku-history")).toBeVisible({ timeout: 60_000 });
  const prefix = page.locator("#sku-prefix");
  await expect(prefix).not.toHaveValue("", { timeout: 30_000 });
  const was = await prefix.inputValue();
  const changed = was === "ZTEST" ? "YTEST" : "ZTEST";
  await prefix.fill(changed);
  await page.getByRole("button", { name: "Save", exact: true }).first().click();

  const first = page.getByTestId("sku-history-item").first();
  // The previous run's put-back ("Restored", naming the same prefix) is on top until the list reloads — pressing Put back
  // on it changed nothing (mobile, CI 2026-12-19). Wait for the new change first.
  await expect(first).not.toContainText("Restored", { timeout: 30_000 });
  await expect(first).toContainText(changed, { timeout: 30_000 });
  await expect(first).toContainText("Prefix");
  await first.getByTestId("sku-history-restore").click();
  await page.getByRole("dialog").getByRole("button", { name: "Put back", exact: true }).click();
  await expect(page.getByTestId("sku-history-item").first()).toContainText("Restored", { timeout: 30_000 });
  await expect(prefix).toHaveValue(was, { timeout: 30_000 });
  expect(crashes).toEqual([]);
});
