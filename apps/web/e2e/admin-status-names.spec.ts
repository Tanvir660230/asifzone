import { test, expect, type Page } from "@playwright/test";

// Settings › Status names (docs/STATUS_NAMES.md): a name saved there is what the Orders page says. Saves one setting and puts it back.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const apiBase = process.env.E2E_API_URL ?? "http://localhost:4000";
const SHOTS = process.env.ADMIN_SHOTS;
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
async function putBack(page: Page) {
  const csrf = (await page.context().cookies()).find((c) => c.name === "csrf_token")?.value;
  const res = await page.request.patch(`${apiBase}/api/settings`, { data: { orderStatusWords: null }, headers: csrf ? { "X-CSRF-Token": csrf } : {} });
  expect(res.ok()).toBe(true);
}

test("a renamed status reads that way on Orders, and a taken name can't be saved", async ({ page, isMobile }) => {
  test.skip(isMobile, "both projects share one database; the phone layout is the next test");
  test.setTimeout(180_000);
  await login(page);
  try {
    await page.goto("/admin/settings?pane=statuses", NAV);
    const pane = page.getByTestId("status-names-pane");
    const packed = pane.getByLabel("Packed", { exact: true });
    await packed.fill("Delivered", { timeout: 60_000 });
    await expect(pane.getByText("“Delivered” is already the name of another status")).toBeVisible();
    await expect(pane.getByTestId("status-names-save")).toBeDisabled();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/names-clash.png`, fullPage: true });
    await packed.fill("বক্স রেডি");
    await pane.getByLabel("Confirmed", { exact: true }).fill("Call done, pack this");
    await pane.getByTestId("status-names-save").click();
    await expect(page.getByText("Saved. Your team reads these names from now on")).toBeVisible();

    // ── the status row on Orders, arriving with the page ──
    await page.goto("/admin/orders", NAV);
    await expect(page.locator("main").getByText("বক্স রেডি").first()).toBeVisible({ timeout: 60_000 });
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/orders.png` });
    if (SHOTS) {
      await page.goto("/admin/orders?f.status=CONFIRMED", NAV);
      await page.waitForTimeout(6_000);
      await page.screenshot({ path: `${SHOTS}/orders-confirmed.png` });
      const link = page.locator('main a[href^="/admin/orders/"]').filter({ hasText: /\d/ }).first();
      if (await link.count()) {
        await link.click();
        await page.waitForTimeout(8_000);
        await page.screenshot({ path: `${SHOTS}/order.png` });
      }
    }
  } finally {
    await putBack(page);
  }
});

test("the names fit a phone", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phone layout");
  test.setTimeout(180_000);
  await login(page);
  await page.goto("/admin/settings?pane=statuses", NAV);
  await expect(page.getByTestId("status-names-pane").getByLabel("Packed", { exact: true })).toBeVisible({ timeout: 60_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/names-phone.png`, fullPage: true });
});
