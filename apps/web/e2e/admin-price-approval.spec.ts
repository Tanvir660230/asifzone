import { test, expect, type Browser, type Page } from "@playwright/test";

// ERP OS W4 — price-cut approval. The owner sets a limit on Orders › Price approvals; a staff cut past it leaves the order
// unchanged and waits; the owner approves on the order page. The test puts the order's price and the rule back.

const OWNER = { email: process.env.SEED_ADMIN_EMAIL ?? "admin@example.com", password: process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!" };
const STAFF = { email: process.env.QA_STAFF_EMAIL ?? "staff@example.com", password: process.env.QA_STAFF_PASSWORD ?? "ChangeMe123!" };
const API = process.env.E2E_API_URL ?? "http://localhost:4000";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };

async function call<T = unknown>(page: Page, path: string, method = "GET", body?: unknown): Promise<{ status: number; body: T }> {
  return page.evaluate(
    async ({ url, method, body }) => {
      const csrf = document.cookie.match(/(?:^|;\s*)csrf_token=([^;]+)/)?.[1];
      const res = await fetch(url, {
        method,
        credentials: "include",
        headers: { "Content-Type": "application/json", ...(csrf ? { "X-CSRF-Token": decodeURIComponent(csrf) } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    },
    { url: `${API}${path}`, method, body },
  ) as Promise<{ status: number; body: T }>;
}

async function login(page: Page, who: { email: string; password: string }) {
  await page.goto("/admin/login", NAV);
  await page.getByLabel("Email").fill(who.email);
  await page.getByLabel("Password").fill(who.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  return page.waitForURL(/\/admin\/(?!login)/, { timeout: 60_000 }).then(() => true, () => false);
}

async function staffPage(browser: Browser) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  return { page, ok: await login(page, STAFF), close: () => ctx.close() };
}

test("a staff price cut past the owner's limit waits, and the owner approves it on the order", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message.split("\n")[0]!));
  expect(await login(page, OWNER)).toBe(true);

  // The owner sets a 10% limit; the change shows under Rule changes.
  await page.goto("/admin/orders/price-approvals", NAV);
  const rule = page.getByTestId("price-approval-rule");
  await expect(rule).toBeVisible({ timeout: 60_000 });
  const before = (await call<{ policy: { priceCutPercent: number | null; priceCutAmount: number | null } }>(page, "/api/settings/approval-policy")).body.policy;
  await page.locator("#cut-percent").fill(before.priceCutPercent === 10 ? "11" : "10");
  await page.getByRole("button", { name: "Save rule" }).click();
  await expect(page.getByTestId("price-rule-history-item").first()).toContainText("Limit (% of items)", { timeout: 30_000 });

  const staff = await staffPage(browser);
  try {
    test.skip(!staff.ok, "No staff login on this database (set QA_STAFF_EMAIL / QA_STAFF_PASSWORD)");
    // An open, unpaid, unbooked order the staff member cuts by half.
    const list = await call<{ items: Array<{ id: string }> }>(staff.page, "/api/orders?status=PENDING&pageSize=30");
    let orderId = "";
    let previous = 0;
    for (const o of list.body?.items ?? []) {
      const d = (await call<{ order: { subtotal: string; priceAdjustment: string } }>(staff.page, `/api/orders/${o.id}`)).body?.order;
      if (!d) continue;
      const cut = -Math.round(Number(d.subtotal) / 2);
      const res = await call<{ pendingApproval?: { id: string } }>(staff.page, `/api/orders/${o.id}/price`, "PATCH", { priceAdjustment: cut, note: "e2e price approval" });
      if (res.status === 202 && res.body.pendingApproval) {
        orderId = o.id;
        previous = Number(d.priceAdjustment);
        break;
      }
    }
    test.skip(!orderId, "No open unpaid order to cut in this database");

    // The owner sees it on All orders and decides on the order page.
    await page.goto("/admin/orders", NAV);
    await expect(page.getByTestId("price-approvals-waiting")).toBeVisible({ timeout: 60_000 });
    await page.goto(`/admin/orders/${orderId}`, NAV);
    await expect(page.getByTestId("price-approval-notice")).toContainText("asked by", { timeout: 60_000 });
    await page.getByTestId("price-approval-approve").first().click();
    await expect(page.getByTestId("price-approval-notice")).toBeHidden({ timeout: 30_000 });

    // Put the order's price back (the owner's own change never waits).
    expect((await call(page, `/api/orders/${orderId}/price`, "PATCH", { priceAdjustment: previous, note: "e2e: put back" })).status).toBe(200);
  } finally {
    await staff.close();
    await call(page, "/api/settings/approval-policy", "PUT", before);
  }
  expect(crashes).toEqual([]);
});
