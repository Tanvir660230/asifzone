import { test, expect, type Page } from "@playwright/test";

// A receipt for one payment on an order (docs/PAPERS.md). The payments are put into the order's answer in the browser, so
// nothing is recorded in the books.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const apiBase = process.env.E2E_API_URL ?? "http://localhost:4000";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };
const SHOTS = process.env.ADMIN_SHOTS;

const payment = (id: string, more: object = {}) => ({ id, provider: "MANUAL", status: "SUCCEEDED", purpose: "ORDER", amount: 500, note: "bKash, paid by brother", backfilled: false, settledAt: "2027-01-01T06:00:00.000Z", recordedBy: "Staff", ...more });

async function login(page: Page) {
  await page.goto("/admin/login", NAV);
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/, NAV);
}

test("a payment prints a receipt; the staff's note only when asked; a cancelled one prints none", async ({ page, context }, info) => {
  test.setTimeout(180_000);
  const shot = async (name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-${name}.png`, fullPage: true }); };
  await login(page);
  const { items } = (await (await page.request.get(`${apiBase}/api/orders?pageSize=1`)).json()) as { items: Array<{ id: string; orderNumber: string }> };
  const order = items[0];
  test.skip(!order, "no order");
  await context.route(new RegExp(`/api/orders/${order!.id}$`), async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.order.status = "CONFIRMED";
    body.order.payment = { ...body.order.payment, total: 2370, paid: 500, refunded: 0, credited: 0, amountDue: 1870, payments: [payment("pay-a"), payment("pay-b", { status: "VOIDED", voidReason: "entered twice" })] };
    await route.fulfill({ response: res, json: body });
  });

  await page.goto(`/admin/orders/${order!.id}`, NAV);
  const link = page.getByTestId("payment-receipt");
  await expect(link).toHaveCount(1, { timeout: 60_000 });
  await link.scrollIntoViewIfNeeded();
  await shot("receipt-link");
  await expect(link).toHaveAttribute("href", `/admin/orders/${order!.id}/receipt/pay-a`);

  await page.goto(`/admin/orders/${order!.id}/receipt/pay-a`, NAV);
  await expect(page.getByTestId("receipt-amount")).toContainText("500", { timeout: 60_000 });
  await expect(page.getByTestId("document-number")).toHaveText(order!.orderNumber);
  await expect(page.getByTestId("receipt-balance")).toContainText("1,870");
  await expect(page.getByTestId("receipt-note")).toHaveCount(0);
  await shot("receipt-a4");
  await page.getByTestId("receipt-with-note").check();
  await expect(page.getByTestId("receipt-note")).toHaveText("bKash, paid by brother");
  await page.getByRole("button", { name: "58 mm" }).click();
  await expect(page.getByTestId("document-sheet")).toHaveAttribute("data-paper", "58mm");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await shot("receipt-58");

  await page.goto(`/admin/orders/${order!.id}/receipt/pay-b`, NAV);
  await expect(page.getByText("This payment was cancelled, so it has no receipt.")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("document-sheet")).toHaveCount(0);
});
