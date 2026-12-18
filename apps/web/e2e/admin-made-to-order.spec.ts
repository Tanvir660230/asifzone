import { test, expect, type Page } from "@playwright/test";

// ERP OS W5 P4: made to order. On a store with production, an order line of a clothing product gets "Make it": it ties
// the line to a production run (a new draft here), the order shows "Being made", and the run lists the order waiting.
// Planning only — stock, packing and courier booking don't change. Writes a draft run and a demand to the test database.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const API = process.env.E2E_API_URL ?? "http://localhost:4000";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };

async function call<T = unknown>(page: Page, path: string): Promise<{ status: number; body: T }> {
  return page.evaluate(async (url) => {
    const res = await fetch(url, { credentials: "include" });
    return { status: res.status, body: await res.json().catch(() => null) };
  }, `${API}${path}`) as Promise<{ status: number; body: T }>;
}

test("an order line is made to order and the run lists the order", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/admin/login", NAV);
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/, NAV);

  const caps = await call<{ production: boolean }>(page, "/api/v1/admin/store-capabilities");
  test.skip(!caps.body?.production, "This store has no production");

  // An open order with a clothing line that isn't being made yet.
  const list = await call<{ items: Array<{ id: string }> }>(page, "/api/orders?status=PENDING&pageSize=40");
  let orderId = "";
  for (const o of list.body?.items ?? []) {
    const s = await call<{ lines: Array<{ producible: boolean; demand: unknown }> }>(page, `/api/v1/manufacturing/orders/${o.id}/make-status`);
    if (s.body?.lines.some((l) => l.producible && !l.demand)) { orderId = o.id; break; }
  }
  test.skip(!orderId, "No open order with a clothing line in this database");

  await page.goto(`/admin/orders/${orderId}`, NAV);
  const items = page.getByTestId("order-items");
  await items.getByTestId("order-item-make-it").first().click();
  const dialog = page.getByRole("dialog", { name: "Make it" });
  await dialog.getByTestId("make-new-run").check();
  await dialog.getByTestId("make-save").click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  const badge = items.getByTestId("order-item-make").first();
  await expect(badge).toContainText(/Being made · MO-\d{6}/, { timeout: 30_000 });

  await badge.click();
  await expect(page).toHaveURL(/production-orders\//, NAV);
  await expect(page.getByTestId("run-demands")).toContainText("Waiting", { timeout: 30_000 });

  // Production home lists it under Made to order, and the row opens the order.
  await page.goto("/admin/manufacturing/home", NAV);
  const row = page.locator(`[data-testid="made-to-order-row"][href="/admin/orders/${orderId}"]`);
  await expect(row).toContainText("Being made", { timeout: 60_000 });
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/admin/orders/${orderId}`), NAV);
});
