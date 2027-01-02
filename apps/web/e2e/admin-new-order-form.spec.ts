import { test, expect, type Page } from "@playwright/test";

// Settings › New order form (docs/NEW_ORDER_FORM.md): what is set there is what New order asks for. Saves one setting and puts it back.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const apiBase = process.env.E2E_API_URL ?? "http://localhost:4000";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };

async function login(page: Page) {
  await page.goto("/admin/login", NAV);
  await expect(async () => {
    await page.getByLabel("Email").fill(adminEmail);
    await page.getByLabel("Password").fill(adminPassword);
    await expect(page.getByLabel("Email")).toHaveValue(adminEmail, { timeout: 1_000 });
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/dashboard/, { timeout: 20_000 });
  }).toPass({ timeout: 90_000 });
}
async function saveForm(page: Page, newOrderForm: unknown) {
  const csrf = (await page.context().cookies()).find((c) => c.name === "csrf_token")?.value;
  const res = await page.request.patch(`${apiBase}/api/settings`, { data: { newOrderForm }, headers: csrf ? { "X-CSRF-Token": csrf } : {} });
  expect(res.ok()).toBe(true);
}
const headings = (page: Page) => page.locator("form h2").allTextContents();

test("what is hidden, required and moved in Settings is how New order looks", async ({ page, isMobile }) => {
  test.skip(isMobile, "both projects share one database; the phone layout is the next test");
  test.setTimeout(180_000);
  await login(page);
  try {
    await saveForm(page, null);
    // ── the form as it always was ──
    await page.goto("/admin/orders/new", NAV);
    await expect(page.getByLabel("Where did they see us? (optional)")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("button", { name: "Add a coupon" })).toBeVisible();
    await expect(page.getByTestId("shop-sale")).toBeVisible();
    expect(await headings(page)).toEqual(["Customer", "Delivery address", "Items"]);

    // ── set up ──
    await page.goto("/admin/settings?pane=neworder", NAV);
    const pane = page.getByTestId("new-order-pane");
    await pane.getByLabel("Where did they see us?").selectOption("must", { timeout: 60_000 });
    await pane.getByLabel("Coupon").selectOption("hide");
    await pane.getByLabel("Sold in the shop").selectOption("hide");
    for (let i = 0; i < 3; i++) await pane.getByRole("button", { name: "Move Items up" }).click();
    await expect(pane.getByRole("button", { name: "Move Items up" })).toBeDisabled();
    await pane.getByTestId("new-order-form-save").click();
    await expect(page.getByText("Saved. New order looks like this from now on")).toBeVisible();

    // ── New order follows ──
    await pane.getByRole("link", { name: "Open New order" }).click();
    await expect(page).toHaveURL(/\/admin\/orders\/new/, NAV);
    await expect(page.getByLabel("Where did they see us?", { exact: true })).toBeVisible({ timeout: 60_000 });
    expect(await headings(page)).toEqual(["Items", "Customer", "Delivery address"]);
    await expect(page.getByRole("button", { name: "Add a coupon" })).toHaveCount(0);
    await expect(page.getByTestId("shop-sale")).toHaveCount(0);
    await page.getByTestId("create-order").click();
    await expect(page.getByRole("alert").filter({ hasText: "where they saw us" })).toBeVisible();
    await expect(page.getByText("Fill this in")).toBeVisible();
    await page.getByLabel("Where did they see us?", { exact: true }).selectOption("TIKTOK");
    await expect(page.getByText("Fill this in")).toHaveCount(0);
  } finally {
    await saveForm(page, null);
  }
});

test("the settings page fits a phone", async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 375, height: 800 });
  await login(page);
  await page.goto("/admin/settings?pane=neworder", NAV);
  await expect(page.getByTestId("new-order-pane").getByLabel("Email")).toBeVisible({ timeout: 60_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
