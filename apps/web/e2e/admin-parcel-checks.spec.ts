import { execSync } from "node:child_process";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";

// Calls > Parcels: a parcel out for days without a result is called or messaged before it comes back. The answer takes it
// off the list. The spec makes its own orders through the admin API and removes them at the end.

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

/** Booked four days ago and still out (test database only: scripts/e2e/mark-booked.ts). */
function markOut(ids: string[]) {
  const script = `npx tsx scripts/e2e/mark-booked.ts ${ids.join(" ")}`;
  const ciThrowaway = process.env.GITHUB_ACTIONS === "true" && process.env.RUNNER_ENVIRONMENT === "github-hosted";
  execSync(ciThrowaway ? script : `npx tsx scripts/with-test-db.ts ${script}`, { cwd: path.resolve(__dirname, "../../api"), stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, E2E_BOOKED_DAYS_AGO: "4" } });
}

async function newOrder(page: Page, variantId: string, customerName: string, n: number) {
  const created = await adminFetch(
    page,
    "/api/orders/admin",
    "POST",
    { items: [{ variantId, quantity: 1 }], customerName, customerPhone: `0171234561${n}`, shippingDivision: "Dhaka", shippingDistrict: "Dhaka", shippingArea: "Mirpur", shippingAddressLine: "House 3, Road 4 (Playwright)", paymentMethod: "COD", confirmNow: true },
    { "Idempotency-Key": `pw-parcels-${Date.now()}-${Math.random()}` },
  );
  const order = created.body?.order as { id: string; orderNumber: string } | undefined;
  expect(order, JSON.stringify(created.body)).toBeTruthy();
  return order!;
}

test("asks about parcels still out, and writes down the answer", async ({ page }, info) => {
  test.setTimeout(120_000);
  // The narrowest phone: anything that wraps or runs off the side shows here first.
  if (info.project.name === "mobile") await page.setViewportSize({ width: 375, height: 812 });
  await login(page);
  const variant = await findVariant(page);
  const orders: Array<{ id: string; orderNumber: string }> = [];
  const names = ["Parcel Tester One", "Mohammad Rafiqul Islam Chowdhury Parcel"];
  try {
    for (const [i, name] of names.entries()) orders.push(await newOrder(page, variant.id, name, i + 1));
    markOut(orders.map((o) => o.id));

    await page.goto("/admin/orders/calls?tab=parcels");
    const row = (name: string) => page.getByTestId("parcel-check-row").filter({ hasText: name });
    await expect(row(names[0]!)).toBeVisible({ timeout: 15_000 });
    await expect(row(names[1]!)).toContainText("days");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await page.screenshot({ path: info.outputPath(`list-${info.project.name}.png`) });

    // The message is ready: Bangla, with the item and what to pay at the door.
    const href = decodeURIComponent((await row(names[0]!).getByTestId("parcel-whatsapp").getAttribute("href")) ?? "");
    expect(href).toContain("https://wa.me/8801712345611");
    expect(href).toContain("আসসালামু আলাইকুম Parcel Tester One");

    await row(names[0]!).getByTestId("parcel-answer").click();
    await expect(row(names[0]!).getByText("What did they say?")).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: info.outputPath(`answer-${info.project.name}.png`) });
    await row(names[0]!).getByTestId("parcel-answer-WILL_TAKE").click();
    await expect(page.getByText("Back on this list in 2 days if it's still out.")).toBeVisible();
    await expect(row(names[0]!)).toHaveCount(0);
    await expect(row(names[1]!)).toBeVisible();

    // The order keeps its status and shows the answer in its history.
    const after = (await adminFetch(page, `/api/orders/${orders[0]!.id}`, "GET")).body?.order as { status: string; statusHistory: Array<{ note: string | null }> };
    expect(after.status).toBe("SHIPPED");
    expect(after.statusHistory.some((h) => h.note?.includes("will take it"))).toBe(true);
  } finally {
    for (const o of orders) {
      await adminFetch(page, `/api/orders/${o.id}/status`, "PATCH", { status: "CANCELLED", note: "Playwright clean-up" });
      await adminFetch(page, `/api/orders/${o.id}`, "DELETE");
      await adminFetch(page, `/api/orders/${o.id}/permanent`, "DELETE");
    }
  }
});
