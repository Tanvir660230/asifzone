import { test, expect, type Page } from "@playwright/test";
import { buildLabelOrders, allReady } from "./fixtures/label-orders";

// Start packing (docs/superpowers/plans/2026-12-11-print-packing-programme.md, phase 2): labels in packing order with a
// separator before each group, one group alone, and only the labels not printed yet. Orders and the printed marks come
// from page.route; the settings go to the real API.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";

const base = buildLabelOrders()[0]!;
const item = (id: string, name: string, color: string, size: string) => ({ ...base.items[0]!, id: `${id}-i-${size}-${color}`, productNameSnapshot: name, colorSnapshot: color, sizeSnapshot: size, quantity: 1 });
const order = (key: string, items: ReturnType<typeof item>[]) => ({ ...base, id: `pack-${key}`, orderNumber: `ORD-PACK-${key.toUpperCase()}`, items });
const orders = [
  order("a", [item("a", "Haven Sleeveless", "Black", "XL")]),
  order("b", [item("b", "Haven Sleeveless", "Black", "L")]),
  order("c", [item("c", "Haven Sleeveless", "Black", "XL"), item("c", "Haven Full Sleeve", "Coffee", "M")]),
  order("d", [item("d", "Haven Sleeveless", "Black", "L")]),
];
const printed = { "pack-a": { counts: { COURIER_LABEL: 1 }, lastPrintedAt: "2026-12-10T10:00:00.000Z" } };

async function login(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/);
}

async function resetLabelSettings(page: Page) {
  const cookies = await page.context().cookies();
  const csrf = cookies.find((c) => c.name === "csrf_token")?.value ?? "";
  await page.request.put("/api/v1/admin/print-preferences/shipping-labels", {
    headers: { "x-csrf-token": csrf },
    data: { device: "e2e-packing-device", prefs: { templateId: "sticker-76x76", copies: 1, packingOrder: false, separators: true } },
  });
}

/** Every label slot in print order: the preview shows one page (one sticker) at a time, so walk the pages. */
async function slots(page: Page): Promise<string[]> {
  const label = page.getByText(/Page \d+ of \d+ · \d+ labels? total/);
  const m = /Page \d+ of (\d+)/.exec((await label.textContent()) ?? "");
  const total = Number(m?.[1] ?? 0);
  const prev = page.getByRole("button", { name: /previous/i });
  while (await prev.isEnabled()) await prev.click();
  const out: string[] = [];
  for (let i = 0; i < total; i++) {
    out.push(...(await page.locator("[data-testid=print-preview] img[data-order-id]").evaluateAll((els) => els.map((el) => el.getAttribute("data-order-id")!))));
    if (i < total - 1) await page.getByRole("button", { name: /^next/i }).click();
  }
  return out;
}

test.setTimeout(240_000);

test("labels print in packing order with separators, one group alone, and only not printed yet", async ({ page }) => {
  await login(page);
  await resetLabelSettings(page);
  await page.route("**/api/orders/bulk/get", (route) => route.fulfill({ json: { orders } }));
  await page.route("**/api/warehouse/print-readiness", (route) => route.fulfill({ json: allReady(orders.map((o) => o.id)) }));
  await page.route("**/api/warehouse/printed", (route) => route.fulfill({ json: { printed: Object.fromEntries(orders.map((o) => [o.id, printed[o.id as keyof typeof printed] ?? { counts: {}, lastPrintedAt: null }])) } }));
  await page.evaluate((ids) => sessionStorage.setItem("print-label-order-ids", JSON.stringify(ids)), orders.map((o) => o.id));
  await page.goto("/admin/orders/print-labels");
  await expect(page.getByTestId("print-prefs-source")).not.toHaveText(/Loading/, { timeout: 30_000 });
  await page.getByLabel("Label template").selectOption("sticker-76x76");

  // Off: the order they came in.
  await page.getByTestId("packing-order").uncheck();
  await expect.poll(() => slots(page), { timeout: 60_000 }).toEqual(["pack-a", "pack-b", "pack-c", "pack-d"]);

  // On: L before XL, the mixed order last, a separator in front of each group.
  await page.getByTestId("packing-order").check();
  await page.getByTestId("packing-separators").check();
  await expect.poll(async () => (await slots(page)).length, { timeout: 60_000 }).toBe(7);
  const withSeparators = await slots(page);
  expect(withSeparators.filter((id) => !id.startsWith("sep:"))).toEqual(["pack-b", "pack-d", "pack-a", "pack-c"]);
  expect(withSeparators.filter((id) => id.startsWith("sep:"))).toHaveLength(3);
  expect(withSeparators[0]).toMatch(/^sep:/);
  await expect(page.getByTestId("print-prefs-summary")).toHaveText(/packing order \+ separators/);

  // Separators off.
  await page.getByTestId("packing-separators").uncheck();
  await expect(page.getByText(/· 4 labels total/)).toBeVisible({ timeout: 60_000 });
  expect(await slots(page)).toEqual(["pack-b", "pack-d", "pack-a", "pack-c"]);

  // The order printed before is marked, and "Not printed yet" leaves it out.
  await expect(page.getByText("Printed", { exact: true })).toHaveCount(1);
  await page.getByTestId("pick-not-printed").click();
  await expect(page.getByText(/· 3 labels total/)).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(3000);
  expect(await slots(page)).toEqual(["pack-b", "pack-d", "pack-c"]);

  // One group alone.
  await page.getByRole("group", { name: "Quick pick" }).getByRole("button", { name: /Black XL/ }).click();
  await expect(page.getByText(/· 1 label total/)).toBeVisible({ timeout: 60_000 });
  expect(await slots(page)).toEqual(["pack-a"]);

  await resetLabelSettings(page);
});

test("stock check: every confirmed order prints, a piece the stock doesn't show is flagged, unconfirmed stays out", async ({ page }) => {
  await login(page);
  await resetLabelSettings(page);
  const missing = { orderItemId: "x", variantId: "v-black-l", product: "Haven Sleeveless", color: "Black", size: "L", want: 1, have: 0 };
  await page.route("**/api/orders/bulk/get", (route) => route.fulfill({ json: { orders } }));
  await page.route("**/api/warehouse/print-readiness", (route) =>
    route.fulfill({
      json: {
        orders: {
          "pack-a": { state: "READY", missing: [] },
          "pack-b": { state: "SHORT", missing: [missing] },
          "pack-c": { state: "READY", missing: [] },
          "pack-d": { state: "UNCONFIRMED", missing: [missing] },
        },
        shortages: [{ variantId: "v-black-l", product: "Haven Sleeveless", color: "Black", size: "L", short: 2, orders: 2 }],
      },
    }),
  );
  await page.evaluate((ids) => sessionStorage.setItem("print-label-order-ids", JSON.stringify(ids)), orders.map((o) => o.id));
  await page.goto("/admin/orders/print-labels");
  await expect(page.getByTestId("print-prefs-source")).not.toHaveText(/Loading/, { timeout: 30_000 });
  await page.getByLabel("Label template").selectOption("sticker-76x76");
  await page.getByTestId("packing-order").uncheck();

  // Opens on every confirmed order — the one whose piece the stock doesn't show is in, flagged (stock is often received
  // late); the unconfirmed one stays out.
  await expect.poll(() => slots(page), { timeout: 60_000 }).toEqual(["pack-a", "pack-b", "pack-c"]);
  await expect(page.getByTestId("print-no-stock-note")).toContainText("1 order needs a piece the stock doesn't show");
  await expect(page.getByTestId("print-not-ready-warning")).toHaveCount(0);

  // What's missing, piece by piece and order by order.
  await page.getByTestId("print-missing").locator("summary").click();
  await expect(page.getByTestId("print-missing")).toContainText("Haven Sleeveless — Black · L");
  await expect(page.getByTestId("print-missing")).toContainText("2 short");
  await expect(page.getByTestId("print-missing")).toContainText("Needs Black · L ×1");

  // The piece really isn't here: one tap leaves it out.
  await page.getByTestId("print-no-stock-note").getByRole("button", { name: "Not here — leave it out" }).click();
  await expect(page.getByText(/· 2 labels total/)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("checkbox", { name: /ORD-PACK-B/ })).not.toBeChecked();
  await expect(page.getByTestId("print-no-stock-note")).toHaveCount(0);

  // The ready group alone, then the unconfirmed one on purpose: warned, and one tap leaves it out again.
  await page.getByTestId("print-group-check").click();
  await expect(page.getByRole("checkbox", { name: /ORD-PACK-D/ })).toBeChecked();
  await expect(page.getByTestId("print-not-ready-warning")).toContainText("1 selected order isn't confirmed or is on hold");
  await page.getByTestId("print-not-ready-warning").getByRole("button", { name: "Leave it out" }).click();
  await expect(page.getByText(/Select at least one order/)).toBeVisible();
});

test("tonight's packing: print what is in stock, find labels printed earlier, see what is missing", async ({ page }) => {
  await login(page);
  await resetLabelSettings(page);
  const row = (o: (typeof orders)[number], extra: Record<string, unknown> = {}) => ({
    id: o.id, orderNumber: o.orderNumber, customerName: o.customerName, status: "PROCESSING", printedAt: null, booked: true,
    items: o.items.map((i) => ({ product: i.productNameSnapshot, color: i.colorSnapshot, size: i.sizeSnapshot, quantity: i.quantity })), missing: [], ...extra,
  });
  const missing = { orderItemId: "x", variantId: "v-black-l", product: "Haven Sleeveless", color: "Black", size: "L", want: 1, have: 0 };
  await page.route("**/api/warehouse/tonight", (route) =>
    route.fulfill({
      json: {
        generatedAt: new Date().toISOString(),
        since: new Date(Date.now() - 6 * 3_600_000).toISOString(),
        lastStockIn: { at: new Date(Date.now() - 30 * 3_600_000).toISOString(), pieces: 43 },
        toPrint: [row(orders[0]!), row(orders[2]!, { booked: false })],
        printedToPack: [row(orders[3]!, { printedAt: new Date(Date.now() - 24 * 3_600_000).toISOString() })],
        waiting: [
          row(orders[1]!, { missing: [missing] }),
          // Printed last night, and the stock still doesn't show its piece (miscounted): it is still one to pack.
          row({ ...orders[3]!, id: "pack-e", orderNumber: "ORD-PACK-E" }, { printedAt: new Date(Date.now() - 20 * 3_600_000).toISOString(), missing: [missing] }),
        ],
        shortages: [{ variantId: "v-black-l", product: "Haven Sleeveless", color: "Black", size: "L", short: 1, orders: 1 }],
        packedTonight: 7,
        toHandOver: 3,
        handedOverTonight: 4,
      },
    }),
  );
  await page.route("**/api/orders/bulk/get", (route) => route.fulfill({ json: { orders } }));
  await page.route("**/api/warehouse/print-readiness", (route) => route.fulfill({ json: allReady(orders.map((o) => o.id)) }));
  await page.goto("/admin/orders/tonight");

  await expect(page.getByRole("region", { name: "Goods in" })).toContainText("43 pcs");
  await expect(page.getByRole("region", { name: "Goods in" })).toContainText("Goods came today?");
  await expect(page.getByRole("region", { name: "Print" })).toContainText("1 not booked with the courier yet");
  await expect(page.getByRole("region", { name: "Pack" })).toContainText("printed earlier");
  await expect(page.getByRole("region", { name: "Pack" })).toContainText("ORD-PACK-D");
  await expect(page.getByRole("region", { name: "Pack" })).toContainText("ORD-PACK-E");
  await expect(page.getByRole("region", { name: "Pack" })).toContainText("2 labels were printed earlier");
  await expect(page.getByTestId("tonight-pack-no-stock")).toContainText("1 needs a piece the stock doesn't show");
  await expect(page.getByRole("region", { name: "Hand over" })).toContainText("4 given to the courier tonight");
  await expect(page.getByRole("region", { name: "Not in stock yet" })).toContainText("Haven Sleeveless — Black · L");
  await expect(page.getByTestId("tonight-no-stock")).toContainText("1 needs a piece the stock doesn't show");

  // Print hands every confirmed order to the print page — the one the stock doesn't show too (received late).
  await page.getByTestId("tonight-print").click();
  await expect(page).toHaveURL(/\/admin\/orders\/print-labels/);
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem("print-label-order-ids") ?? "[]"))).toEqual(["pack-a", "pack-c", "pack-b"]);
  await resetLabelSettings(page);
});
