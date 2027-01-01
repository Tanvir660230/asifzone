import { expect, test, type Page } from "@playwright/test";

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const api = process.env.E2E_API_URL ?? "http://localhost:4000";

async function login(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/);
}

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
    { "Idempotency-Key": `pw-tablet-${name.replace(/\s+/g, "-")}` },
  );
  const id = (res.body?.order as { id: string } | undefined)?.id;
  expect(id, JSON.stringify(res.body)).toBeTruthy();
  return id!;
}

/** Three fresh orders at the top of the list, removed afterwards. */
async function withOrders(page: Page, run: () => Promise<void>) {
  const tag = `Tablet${Date.now().toString(36)}`;
  const ids: string[] = [];
  try {
    for (const n of [1, 2, 3]) ids.push(await placeOrder(page, `${tag} ${n}`));
    await run();
  } finally {
    for (const id of ids) {
      await adminFetch(page, `/api/orders/${id}`, "DELETE");
      await adminFetch(page, `/api/orders/${id}/permanent`, "DELETE");
    }
  }
}

/** Tablets: the order opens beside the list (components/ui/list-detail.tsx); phones keep the drawer. */
test.describe("Orders on a tablet", () => {
  test.use({ viewport: { width: 820, height: 1180 } });

  test("an order opens beside the list, another can be tapped, and closing gives the full list back", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page);
    await withOrders(page, async () => {
      await page.goto("/admin/orders");
      const cards = page.getByTestId("order-card");
      await expect(cards.nth(1)).toBeVisible();
      const pane = page.getByTestId("detail-pane");
      await expect(pane).toHaveCount(0);

      await cards.nth(0).getByRole("button").first().click();
      await expect(pane.getByTestId("order-detail")).toBeVisible();
      await expect(page.getByRole("dialog", { name: "Order details" })).toHaveCount(0);
      await expect(cards.nth(0)).toHaveAttribute("aria-current", "true");

      // The list is still there and still works while an order is open.
      const [list, detail] = [await cards.nth(0).boundingBox(), await pane.boundingBox()];
      expect(list!.x + list!.width).toBeLessThan(detail!.x);
      const second = (await cards.nth(1).getAttribute("aria-label"))!.replace("Order ", "");
      await cards.nth(1).getByRole("button").first().click();
      await expect(pane.getByRole("heading", { name: second })).toBeVisible();
      await expect(cards.nth(1)).toHaveAttribute("aria-current", "true");

      // The column ends above the tab bar, so its last button can always be reached.
      const tabBar = await page.locator("[data-admin-tab-bar]").boundingBox();
      const box = await pane.boundingBox();
      expect(box!.y + box!.height).toBeLessThanOrEqual(tabBar!.y);

      await pane.getByRole("button", { name: "Close" }).click();
      await expect(pane).toHaveCount(0);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(1);
    });
  });
});

test.describe("Orders on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the first screen has the title in the bar, Create order one tap away and three orders", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page);
    await withOrders(page, async () => {
      await page.goto("/admin/orders");
      const cards = page.getByTestId("order-card");
      await expect(cards.nth(2)).toBeVisible();
      const tabBar = await page.locator("[data-admin-tab-bar]").boundingBox();
      const third = await cards.nth(2).boundingBox();
      expect(third!.y).toBeLessThan(tabBar!.y);
      await expect(page.getByTestId("orders-phone-pills").getByRole("button", { name: /^All/ })).toBeVisible();
      // The statuses a person works by are on the screen without swiping (owner, 2026-12-27): Pending first.
      await expect(page.getByTestId("orders-phone-pills").getByRole("button", { name: /^Pending/ })).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId("orders-phone-pills").getByRole("button", { name: /^Confirmed/ })).toBeInViewport();
      // The pills never cover each other: the queues' menu opens in its own row under the statuses.
      await page.getByRole("button", { name: "More views" }).click();
      await expect(page.getByRole("menu", { name: "More views" })).toBeVisible();
      await page.keyboard.press("Escape");
      await page.getByTestId("orders-toolbar").getByRole("link", { name: "Create order" }).click();
      await expect(page).toHaveURL(/\/admin\/orders\/new/);
    });
  });
});

/** The same split on Customers. */
test.describe("Other lists on a tablet", () => {
  test.use({ viewport: { width: 820, height: 1180 } });

  test("a customer opens beside the list and Escape closes it", async ({ page }) => {
    await login(page);
    await withOrders(page, async () => {
      await page.goto("/admin/customers");
      const row = page.locator('[data-testid="customer-row"]:visible').first();
      await row.getByRole("button").first().click();
      const pane = page.getByTestId("detail-pane");
      await expect(pane).toBeVisible();
      await expect(row).toBeVisible();
      await expect(page.getByRole("dialog", { name: "Customer details" })).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(pane).toHaveCount(0);
    });
  });
});

test.describe("Titles on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("Products and Customers keep their add button beside the search", async ({ page }) => {
    await login(page);
    await page.goto("/admin/customers");
    await page.getByRole("button", { name: "Add customer" }).click();
    await expect(page.getByRole("dialog", { name: "Add customer" })).toBeVisible();
    await page.goto("/admin/products");
    await page.getByRole("link", { name: "Add product" }).first().click();
    await expect(page).toHaveURL(/\/admin\/products\/new/);
  });
});

for (const viewport of [{ width: 1280, height: 720 }, { width: 1366, height: 768 }]) test.describe(`Orders on a ${viewport.width}px laptop`, () => {
  test.use({ viewport });

  test("search and Create order share one row, above the statuses and three orders", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page);
    await withOrders(page, async () => {
      await page.goto("/admin/orders");
      const rows = page.getByTestId("order-row");
      // a hair under 1: a fraction of a pixel of the row can round off at some screen densities
      await expect(rows.nth(2)).toBeInViewport({ ratio: 0.95 });
      const bar = page.getByTestId("orders-toolbar");
      const search = await bar.getByRole("textbox", { name: "Search orders" }).or(bar.getByRole("searchbox", { name: "Search orders" })).boundingBox();
      const create = await bar.getByRole("link", { name: "Create order" }).boundingBox();
      expect(Math.abs(search!.y + search!.height / 2 - (create!.y + create!.height / 2))).toBeLessThan(8);
      // One of each on the page: the header's copies are hidden from xl.
      await expect(page.getByRole("heading", { name: "Orders", exact: true })).toHaveCount(1);
      await expect(page.getByRole("link", { name: "Create order" })).toHaveCount(1);
      await expect(page.getByRole("group", { name: /Filter by status/ }).getByRole("button", { name: /^Pending/ })).toBeInViewport({ ratio: 1 });
      await expect(bar.getByRole("button", { name: "Export CSV" })).toBeVisible();
    });
  });
});
