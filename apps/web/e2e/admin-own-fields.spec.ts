import { test, expect, type Page } from "@playwright/test";

// Settings › Your fields (docs/OWN_FIELDS.md): the owner makes a field, it is filled in on an order, shows on the list, and
// filters it. Uses its own field and switches it off at the end.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const apiBase = process.env.E2E_API_URL ?? "http://localhost:4000";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };
const SHOTS = process.env.ADMIN_SHOTS;

async function login(page: Page, next: string) {
  await page.goto(`/admin/login?next=${encodeURIComponent(next)}`, NAV);
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test("a field is made, filled in on an order, shown on the list and filtered by", async ({ page }, info) => {
  test.setTimeout(240_000);
  const shot = async (name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-${name}.png` }); };
  const name = `Wrap ${Date.now().toString(36)}`;
  await login(page, "/admin/settings?pane=fields");
  const orders = page.getByTestId("fields-orders");
  await expect(orders).toBeVisible({ timeout: 60_000 });

  await page.getByTestId("field-add-orders").click();
  await orders.getByLabel("Field name").last().fill(name);
  // A choice without choices can't be saved.
  await orders.getByLabel(`What ${name} holds`).selectOption("choice");
  await expect(page.getByText(`Add at least one choice to "${name}"`)).toBeVisible();
  await orders.getByLabel(`Choice 1 of ${name}`).fill("Red paper");
  await orders.getByLabel(`Choice 2 of ${name}`).fill("Box");
  const row = orders.getByTestId("field-row").last();
  await row.getByText("On the list").click();
  await shot("fields-settings");
  await page.getByTestId("fields-save").click();
  await expect(page.getByTestId("fields-save")).toHaveCount(0, { timeout: 30_000 });
  // Saved: what kind it is can't change any more.
  await expect(orders.getByLabel(`What ${name} holds`)).toHaveCount(0);

  const newest = (await (await page.request.get(`${apiBase}/api/orders?pageSize=1`)).json()) as { items: Array<{ id: string; orderNumber: string }> };
  const { id, orderNumber: number } = newest.items[0]!;
  await page.goto(`/admin/orders/${id}`, NAV);
  const card = page.getByTestId("own-fields");
  await card.getByTestId("own-fields-edit").click({ timeout: 60_000 });
  await card.getByLabel(name).selectOption({ label: "Red paper" });
  await card.scrollIntoViewIfNeeded();
  await shot("fields-form");
  await card.getByTestId("own-fields-save").click();
  await expect(card.getByTestId("own-fields-save")).toHaveCount(0, { timeout: 30_000 });
  await expect(card).toContainText("Red paper");
  await shot("fields-card");

  await page.goto("/admin/orders", NAV);
  await expect(page.getByTestId("own-field-lines").locator("visible=true").filter({ hasText: name }).first()).toContainText("Red paper", { timeout: 60_000 });
  await page.getByRole("button", { name: /^Filters/ }).locator("visible=true").first().click();
  await page.locator("#f-own-field").selectOption({ label: name });
  await page.locator("#f-own-value").selectOption({ label: "Red paper" });
  await shot("fields-filter");
  await expect(page).toHaveURL(/f\.field=fld_/);
  await page.keyboard.press("Escape");
  await expect(page.getByText(`${name}: Red paper`).locator("visible=true").first()).toBeVisible();
  await expect(page.getByTestId("own-field-lines").locator("visible=true")).toHaveCount(1, { timeout: 30_000 });
  await expect(page.getByText(number).locator("visible=true").first()).toBeVisible();
  await shot("fields-list");

  // Switched off: no longer offered.
  await page.goto("/admin/settings?pane=fields", NAV);
  await page.getByRole("switch", { name: `Use ${name}` }).click({ timeout: 60_000 });
  await page.getByTestId("fields-save").click();
  await expect(page.getByTestId("fields-save")).toHaveCount(0, { timeout: 30_000 });
});
