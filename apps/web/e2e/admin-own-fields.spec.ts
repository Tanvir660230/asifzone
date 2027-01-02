import { test, expect, type Page } from "@playwright/test";

// Settings › Your fields (docs/OWN_FIELDS.md): the owner makes a field, New order asks for it, and it shows on the order,
// the packing sheet and the list, and filters the list. Uses its own field, always switched off at the end: New order would
// ask the other tests for it.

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

test.afterEach(async ({ page }) => {
  const list = (await (await page.request.get(`${apiBase}/api/own-fields`)).json()) as { version: string; fields: Array<{ name: string; hidden: boolean }> };
  if (!list.fields?.some((f) => f.name.startsWith("Wrap ") && !f.hidden)) return;
  const csrf = (await page.context().cookies()).find((c) => c.name === "csrf_token")?.value ?? "";
  const fields = list.fields.map((f) => (f.name.startsWith("Wrap ") ? { ...f, hidden: true } : f));
  const res = await page.request.put(`${apiBase}/api/own-fields`, { data: { fields, version: list.version }, headers: { "X-CSRF-Token": decodeURIComponent(csrf) } });
  expect(res.ok()).toBe(true);
});

test("a field is made, asked for on New order, changed on the order, printed, shown on the list and filtered by", async ({ page }, info) => {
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
  await row.getByLabel(`${name} on New order`).selectOption("must");
  await row.getByText("On the packing sheet").click();
  await row.getByText("On the invoice").click();
  await shot("fields-settings");
  await page.getByTestId("fields-save").click();
  await expect(page.getByTestId("fields-save")).toHaveCount(0, { timeout: 30_000 });
  // Saved: what kind it is can't change any more.
  await expect(orders.getByLabel(`What ${name} holds`)).toHaveCount(0);

  // New order: it can't be made without the field.
  await page.goto("/admin/orders/new", NAV);
  await expect(page.getByTestId("new-order-fields")).toBeVisible({ timeout: 60_000 });
  await page.getByLabel("Full name").fill("E2E Own Fields");
  await page.getByLabel("Phone").fill("01712345678");
  const area = page.getByRole("combobox", { name: "Area / Thana" });
  await area.click();
  await area.fill("Uttara");
  await area.press("Enter");
  await page.getByLabel("Address", { exact: true }).fill("House 1, Road 2");
  await page.getByRole("textbox", { name: "Search products to add" }).fill("a");
  const sellable = page.getByRole("button", { name: /in stock|not stock-tracked/ }).and(page.locator(":enabled"));
  const results = page.locator("div.absolute > div > button");
  await expect(results.first()).toBeVisible();
  for (let i = 0; i < (await results.count()) && !(await sellable.first().isVisible().catch(() => false)); i++) await results.nth(i).click();
  await sellable.first().click();
  const create = page.getByRole("button", { name: /Create order — .*\d/ });
  await create.click();
  await expect(page.locator("aside").getByRole("alert")).toContainText(name);
  await expect(page.getByLabel(name)).toBeFocused();
  await shot("fields-new-order");
  await page.getByLabel(name).selectOption({ label: "Box" });
  await create.click();
  await expect(page).toHaveURL(/\/admin\/orders\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  const number = (await page.getByRole("heading", { level: 1 }).textContent({ timeout: 60_000 }))!.trim();
  const id = page.url().split("/").pop()!;
  const card = page.getByTestId("own-fields");
  await expect(card).toContainText("Box", { timeout: 60_000 });
  await card.getByTestId("own-fields-edit").click();
  await card.getByLabel(name).selectOption({ label: "Red paper" });
  await card.scrollIntoViewIfNeeded();
  await shot("fields-form");
  await card.getByTestId("own-fields-save").click();
  await expect(card.getByTestId("own-fields-save")).toHaveCount(0, { timeout: 30_000 });
  await expect(card).toContainText("Red paper");
  await shot("fields-card");

  await page.evaluate((orderId) => sessionStorage.setItem("pick-list-order-ids", JSON.stringify([orderId])), id);
  await page.goto("/admin/orders/pick-list", NAV);
  await expect(page.getByTestId("sheet-own-fields")).toContainText(`${name}:Red paper`, { timeout: 60_000 });
  await page.getByTestId("sheet-own-fields").scrollIntoViewIfNeeded();
  await shot("fields-sheet");

  // The invoice: the full sheet, and the receipt printer's roll.
  await page.goto(`/admin/orders/${id}/invoice`, NAV);
  await expect(page.getByTestId("invoice-fields")).toContainText(`${name}Red paper`, { timeout: 60_000 });
  await shot("fields-invoice");
  await page.getByRole("button", { name: "80 mm" }).click();
  await expect(page.getByTestId("invoice-fields")).toContainText(`${name}: Red paper`);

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
