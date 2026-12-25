import { execSync } from "node:child_process";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";

// Returned parcels scanned back in a batch are finished together, right after the scan or from To inspect. When the
// shelf was counted after the scan, the person says whether that count had them, so no piece is added to stock twice.
// The spec makes its own orders through the admin API and removes them at the end.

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

type Variant = { id: string; stock: number; isActive?: boolean };

async function findVariant(page: Page, id?: string) {
  const { body } = await adminFetch(page, "/api/products/storefront?pageSize=60", "GET");
  const all = ((body?.items ?? []) as Array<{ trackInventory: boolean; variants: Variant[] }>).filter((p) => p.trackInventory).flatMap((p) => p.variants);
  const variant = id ? all.find((v) => v.id === id) : all.find((v) => v.isActive !== false && v.stock >= 5);
  expect(variant, "a tracked product with stock").toBeTruthy();
  return variant!;
}

/** Booked with the courier, as a real booking leaves it (test database only — see admin-parcel-scanning.spec.ts). */
function markBooked(id: string) {
  const script = `npx tsx scripts/e2e/mark-booked.ts ${id}`;
  const ciThrowaway = process.env.GITHUB_ACTIONS === "true" && process.env.RUNNER_ENVIRONMENT === "github-hosted";
  execSync(ciThrowaway ? script : `npx tsx scripts/with-test-db.ts ${script}`, { cwd: path.resolve(__dirname, "../../api"), stdio: ["ignore", "pipe", "inherit"] });
}

/** One refused parcel on its way back. */
async function parcelComingBack(page: Page, variantId: string, n: number) {
  const created = await adminFetch(
    page,
    "/api/orders/admin",
    "POST",
    {
      items: [{ variantId, quantity: 1 }],
      customerName: `Return Tester ${n}`,
      customerPhone: `0171234569${n}`,
      shippingDivision: "Dhaka",
      shippingDistrict: "Dhaka",
      shippingArea: "Mirpur",
      shippingAddressLine: "House 3, Road 4 (Playwright)",
      paymentMethod: "COD",
      confirmNow: true,
    },
    { "Idempotency-Key": `pw-finish-${Date.now()}-${Math.random()}` },
  );
  const order = created.body?.order as { id: string; orderNumber: string } | undefined;
  expect(order, JSON.stringify(created.body)).toBeTruthy();
  markBooked(order!.id);
  for (const status of ["SHIPPED", "CANCELLED"]) {
    const res = await adminFetch(page, `/api/orders/${order!.id}/status`, "PATCH", { status, note: "Refused (Playwright)" });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  }
  return order!;
}

async function scanBatch(page: Page, orderNumbers: string[]) {
  await page.goto("/admin/orders/returns-in?view=batch");
  for (const [i, n] of orderNumbers.entries()) {
    await page.getByTestId("scan-input").fill(n);
    await page.getByTestId("scan-input").press("Enter");
    await expect(page.getByTestId("scan-list").getByText(n).first()).toBeVisible();
    await expect(page.getByText(`${i + 1} to confirm`)).toBeVisible();
  }
  await page.getByRole("button", { name: new RegExp(`Confirm ${orderNumbers.length} parcel`) }).filter({ visible: true }).first().click();
  await expect(page.getByTestId("finish-batch")).toBeVisible();
}

const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test("finishes a scanned batch at once, and never adds a counted piece twice", async ({ page }, info) => {
  test.setTimeout(120_000);
  // The narrowest phone: anything that wraps or moves under a press shows here first.
  if (info.project.name === "mobile") await page.setViewportSize({ width: 375, height: 812 });
  await login(page);
  // The station resumes this admin's open batch — start from a clean one.
  const open = (await adminFetch(page, "/api/parcel-scans/batches/current?kind=RETURN", "GET")).body?.batch as { id: string } | null;
  if (open) await adminFetch(page, `/api/parcel-scans/batches/${open.id}/cancel`, "POST");
  const variant = await findVariant(page);
  const orders: Array<{ id: string; orderNumber: string }> = [];
  try {
    for (let n = 1; n <= 3; n++) orders.push(await parcelComingBack(page, variant.id, n));
    const out = (await findVariant(page, variant.id)).stock;

    // The first parcel is finished straight after the scan: one more on the shelf.
    await scanBatch(page, [orders[0]!.orderNumber]);
    expect(await noSideways(page)).toBe(true);
    await page.screenshot({ path: info.outputPath(`batch-done-${info.project.name}.png`) });
    await page.getByTestId("finish-batch").click();
    await expect(page.getByTestId("bulk-receive-summary")).toContainText("Stock goes up by 1.");
    await page.getByTestId("bulk-receive-confirm").click();
    await expect(page.getByTestId("bulk-receive-row")).toHaveAttribute("data-action", "RECEIVED");
    await page.getByRole("button", { name: "Done" }).click();
    expect((await findVariant(page, variant.id)).stock).toBe(out + 1);

    // The other two are left for later, and the shelf is counted in between.
    await scanBatch(page, orders.slice(1).map((o) => o.orderNumber));
    const counted = await adminFetch(page, "/api/v1/finance/center/stock-counts", "POST", { variantId: variant.id, counted: out + 3 });
    expect(counted.status, JSON.stringify(counted.body)).toBe(201);
    const before = (await findVariant(page, variant.id)).stock;

    // One of them from its own order page: Receive waits for the answer.
    await page.goto(`/admin/orders/${orders[1]!.id}`);
    const card = page.getByTestId("parcel-coming-back");
    await expect(card.getByTestId("parcel-received")).toBeDisabled();
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`order-page-${info.project.name}.png`) });
    await card.getByTestId("already-counted-yes").click();
    await card.getByTestId("parcel-received").click();
    await expect(page.getByTestId("parcel-coming-back")).toHaveCount(0);
    expect((await findVariant(page, variant.id)).stock).toBe(before);

    // The last from To inspect.
    await page.goto("/admin/orders?f.queue=inspectionPending");
    await expect(page.getByTestId("put-away-bar")).toBeVisible();
    expect(await noSideways(page)).toBe(true);
    await page.screenshot({ path: info.outputPath(`to-inspect-${info.project.name}.png`) });
    await page.getByTestId("put-away-all").click();
    await expect(page.getByTestId("bulk-receive-confirm")).toBeDisabled();
    await page.waitForTimeout(400); // the sheet has slid in before the picture
    await page.screenshot({ path: info.outputPath(`question-${info.project.name}.png`) });
    await page.getByTestId("already-counted-yes").click();
    await expect(page.getByTestId("already-counted-yes")).toContainText("Adds nothing");
    await expect(page.getByTestId("bulk-receive-confirm")).toBeEnabled();
    await expect(page.getByTestId("already-counted-yes")).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(400); // the picked button finishes its colour change before the picture
    await page.screenshot({ path: info.outputPath(`answered-${info.project.name}.png`) });
    await page.getByTestId("bulk-receive-confirm").click();
    await expect(page.getByTestId("bulk-receive-row").filter({ hasText: orders[2]!.orderNumber })).toHaveAttribute("data-action", "RECEIVED");
    await page.screenshot({ path: info.outputPath(`finished-${info.project.name}.png`) });
    expect((await findVariant(page, variant.id)).stock).toBe(before);
  } finally {
    for (const o of orders) {
      await adminFetch(page, `/api/orders/${o.id}`, "DELETE");
      await adminFetch(page, `/api/orders/${o.id}/permanent`, "DELETE");
    }
  }
});
