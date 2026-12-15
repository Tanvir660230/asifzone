import { test, expect, type Page } from "@playwright/test";
import { buildLabelOrders, allReady } from "./fixtures/label-orders";

// Print settings follow the person (docs/superpowers/plans/2026-12-11-print-settings-sync.md): the label page opens
// with what was last used, offers the last setups, and calibration sets the printer offset. Orders come from
// page.route like label-print.spec.ts; the settings go to the real API.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const orders = buildLabelOrders().slice(0, 2);

async function login(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/);
}

async function openLabels(page: Page) {
  await page.route("**/api/orders/bulk/get", (route) => route.fulfill({ json: { orders } }));
  await page.route("**/api/warehouse/print-readiness", (route) => route.fulfill({ json: allReady(orders.map((o) => o.id)) }));
  await page.evaluate((ids) => sessionStorage.setItem("print-label-order-ids", JSON.stringify(ids)), orders.map((o) => o.id));
  await page.goto("/admin/orders/print-labels");
  await expect(page.getByTestId("print-prefs-source")).not.toHaveText(/Loading/, { timeout: 30_000 });
}

test.describe("print settings follow you", () => {
  test.describe.configure({ mode: "serial" });

  test("label settings are kept, recent setups come back, calibration moves the print", async ({ page, context }) => {
    await login(page);
    await openLabels(page);

    // Pick a 3×3 sticker with 2 copies.
    await page.getByLabel("Label template").selectOption("sticker-76x76");
    await page.getByLabel("Copies", { exact: true }).fill("2");
    await expect(page.getByTestId("print-prefs-summary")).toHaveText(/76 × 76 mm sticker · 203 DPI · 2 copies/);
    await expect(page.getByTestId("print-prefs-source")).toHaveText("Your last settings on this device");

    // Print once (the dialog itself is the browser's; the setup is what matters), so it becomes a recent setup.
    await page.evaluate(() => {
      window.print = () => undefined;
    });
    await page.getByRole("button", { name: /^Print all/ }).click();

    // Reload: the page opens with the same settings.
    await page.waitForTimeout(1200); // the save waits for the clicking to stop
    await openLabels(page);
    await expect(page.getByLabel("Label template")).toHaveValue("sticker-76x76");
    await expect(page.getByTestId("print-prefs-summary")).toHaveText(/2 copies/);

    // Another setup, then the recent chip brings the 3×3 back.
    await page.getByLabel("Label template").selectOption("a4-6up");
    await expect(page.getByTestId("print-prefs-recent").first()).toHaveText(/76 × 76 mm sticker/);
    await page.getByTestId("print-prefs-recent").first().click();
    await expect(page.getByLabel("Label template")).toHaveValue("sticker-76x76");

    // A second device (fresh browser storage) opens with this account's last settings.
    const other = await context.browser()!.newContext();
    const phone = await other.newPage();
    await login(phone);
    await openLabels(phone);
    await expect(phone.getByLabel("Label template")).toHaveValue("sticker-76x76");
    await expect(phone.getByTestId("print-prefs-source")).toHaveText("Your last settings from another device");
    await other.close();

    // Calibration: right edge cut 2 mm, top edge cut 1 mm → move right −2, down +1.
    await page.getByTestId("calibrate-printer").click();
    await page.evaluate(() => {
      window.print = () => undefined;
    });
    await page.getByTestId("calibration-print").click();
    await page.getByRole("group", { name: "Right edge: first number you can read" }).getByRole("button", { name: "2" }).click();
    await page.getByRole("group", { name: "Top edge: first number you can read" }).getByRole("button", { name: "1" }).click();
    await expect(page.getByTestId("calibration-result")).toHaveText(/The print moves 2 mm left and 1 mm down/);
    await page.getByTestId("calibration-apply").click();
    await expect(page.locator("#offset-x")).toHaveValue("-2");
    await expect(page.locator("#offset-y")).toHaveValue("1");
  });
});

// Each run starts, and leaves other specs, with the standard settings: this admin's label settings are emptied (the last-used entry
// becomes "nothing", so a fresh browser falls back to the defaults).
async function resetLabelSettings(browser: import("@playwright/test").Browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await login(page);
  const csrf = (await context.cookies()).find((c) => c.name === "csrf_token")?.value ?? "";
  const api = process.env.E2E_API_URL ?? "http://localhost:4000";
  const res = await page.request.put(`${api}/api/v1/admin/print-preferences/shipping-labels`, {
    data: { device: "e2e-reset-device", prefs: {} },
    headers: { "X-CSRF-Token": csrf },
  });
  expect(res.status()).toBe(200);
  await context.close();
}

test.beforeAll(async ({ browser }) => resetLabelSettings(browser));
test.afterAll(async ({ browser }) => resetLabelSettings(browser));
