import { test, expect, type Page } from "@playwright/test";

// Orders audit (docs/ORDERS_AUDIT_2026-12-17.md): one-tap date ranges in Filters, the selection's total in the bulk bar,
// and only the visible layout built (table from 1280px, cards below). Read-only — nothing is changed.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";

async function login(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/);
}

const today = () => new Date().toLocaleDateString("en-CA");

test("Filters › Placed: Today sets both dates in one tap, and a second tap clears them", async ({ page }) => {
  await login(page);
  await page.goto("/admin/orders");
  await page.getByRole("button", { name: /^Filters/ }).click();
  const presets = page.getByTestId("orders-date-presets");
  await presets.getByRole("button", { name: "Today" }).click();
  await expect(page).toHaveURL(new RegExp(`from=${today()}.*to=${today()}|to=${today()}.*from=${today()}`));
  await expect(presets.getByRole("button", { name: "Today" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#f-date-from")).toHaveValue(today());
  await presets.getByRole("button", { name: "Today" }).click();
  await expect(page).not.toHaveURL(/from=/);
});

test("only the layout on screen is built, and a selection shows its total", async ({ page }) => {
  await login(page);
  await page.goto("/admin/orders");
  const wide = (page.viewportSize()?.width ?? 0) >= 1280;
  const rows = page.locator(wide ? '[data-testid="order-row"]' : '[data-testid="order-card"]');
  await expect(rows.first().or(page.getByText(/No orders/))).toBeVisible();
  // the other layout isn't in the page at all
  await expect(page.locator(wide ? '[data-testid="order-card"]' : '[data-testid="order-row"]')).toHaveCount(0);
  if (await rows.count()) {
    await rows.first().getByRole("checkbox").first().check();
    await expect(page.getByTestId("bulk-total")).toHaveText(/৳/);
  }
});

const api = process.env.E2E_API_URL ?? "http://localhost:4000";

function adminFetch(page: Page, path: string, method: string, body?: unknown, headers: Record<string, string> = {}) {
  return page.evaluate(
    async ({ url, method, body, headers }) => {
      const csrf = document.cookie.match(/(?:^|;\s*)csrf_token=([^;]+)/)?.[1];
      const res = await fetch(url, {
        method,
        credentials: "include",
        headers: { "Content-Type": "application/json", ...(csrf ? { "X-CSRF-Token": decodeURIComponent(csrf) } : {}), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: res.status, body: (await res.json().catch(() => null)) as Record<string, unknown> | null };
    },
    { url: `${api}${path}`, method, body, headers },
  );
}

async function placeOrder(page: Page, name: string): Promise<string> {
  const { body: catalog } = await adminFetch(page, "/api/products/storefront?pageSize=60", "GET");
  const items = (catalog?.items ?? []) as Array<{ trackInventory: boolean; variants: Array<{ id: string; stock: number; isActive?: boolean }> }>;
  const variant = items.flatMap((p) => p.variants.filter((v) => v.isActive !== false && (!p.trackInventory || v.stock > 2)))[0];
  expect(variant, "a variant with stock").toBeTruthy();
  const res = await adminFetch(
    page,
    "/api/orders/admin",
    "POST",
    {
      items: [{ variantId: variant!.id, quantity: 1 }],
      customerName: name,
      customerPhone: "01712345670",
      shippingDivision: "Dhaka",
      shippingDistrict: "Dhaka",
      shippingArea: "Uttara",
      shippingAddressLine: "House 5, Road 6 (Playwright)",
      paymentMethod: "COD",
    },
    { "Idempotency-Key": `pw-quick-${name.replace(/\s+/g, "-")}` },
  );
  const id = (res.body?.order as { id: string } | undefined)?.id;
  expect(id, JSON.stringify(res.body)).toBeTruthy();
  return id!;
}

test("while rows are held, 'N new' counts a new order even when another one left the view", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 1280, "desktop table flow");
  test.setTimeout(150_000);
  await login(page);
  const tag = `Arrive${Date.now().toString(36)}`;
  const ids: string[] = [];
  try {
    ids.push(await placeOrder(page, `${tag} A`), await placeOrder(page, `${tag} B`));
    await page.goto(`/admin/orders?q=${tag}`);
    const rows = page.locator('[data-testid="order-row"]');
    await expect(rows).toHaveCount(2);
    // Holding: a row is selected, so the list stops refreshing and only peeks.
    await rows.filter({ hasText: `${tag} A` }).getByRole("checkbox").first().check();
    await page.waitForTimeout(2_000); // the hold's first peek sets the baseline
    // One leaves the view (trashed) and one arrives — the totals net to 0, the pill must still say 1.
    await adminFetch(page, `/api/orders/${ids[1]}`, "DELETE");
    ids.push(await placeOrder(page, `${tag} C`));
    await expect(page.getByText(/1 new order in this view/)).toBeVisible({ timeout: 45_000 });
  } finally {
    for (const id of ids) {
      await adminFetch(page, `/api/orders/${id}`, "DELETE");
      await adminFetch(page, `/api/orders/${id}/permanent`, "DELETE");
    }
  }
});

test("a Pending order opens on its call card on a phone, and New order for the customer fills their details", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 1024, "the phone layout");
  test.setTimeout(90_000);
  await login(page);
  const name = `Repeat${Date.now().toString(36)}`;
  const id = await placeOrder(page, name);
  try {
    await page.goto(`/admin/orders/${id}`);
    const call = page.getByTestId("order-call-panel");
    const customer = page.getByTestId("order-customer");
    await expect(call).toBeVisible();
    const [callBox, customerBox] = [await call.boundingBox(), await customer.boundingBox()];
    expect(callBox!.y).toBeLessThan(customerBox!.y);
    // The four outcomes used for 99% of calls are on screen; the rare ones wait behind More.
    const outcomes = call.getByRole("group", { name: "What happened on the call?" });
    await expect(outcomes.getByRole("button", { name: "Phone off" })).toBeVisible();
    await expect(outcomes.getByRole("button", { name: "Wrong number" })).toHaveCount(0);

    await customer.getByTestId("new-order-for-customer").click();
    await expect(page).toHaveURL(/\/admin\/orders\/new\?phone=/);
    await expect(page.locator("#customerName")).toHaveValue(name);
    await expect(page.locator("#shippingAddressLine")).toHaveValue(/House 5/);
  } finally {
    await adminFetch(page, `/api/orders/${id}`, "DELETE");
    await adminFetch(page, `/api/orders/${id}/permanent`, "DELETE");
  }
});
