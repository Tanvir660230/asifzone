import { test, expect, type Page } from "@playwright/test";

// Settings › Papers (docs/PAPERS.md): what the store chooses there is what the invoice prints, on a full sheet and on a
// receipt roll; the built-in look comes back. Saves one setting and puts it back after every test.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const apiBase = process.env.E2E_API_URL ?? "http://localhost:4000";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };
const NOTE = "Exchange within 3 days · ৩ দিনের মধ্যে বদল";

async function login(page: Page) {
  await page.goto("/admin/login", NAV);
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/, NAV);
}

async function api(page: Page, method: string, path: string, data?: unknown) {
  const csrf = (await page.context().cookies()).find((c) => c.name === "csrf_token")?.value;
  const res = await page.request.fetch(`${apiBase}/api${path}`, { method, data, headers: csrf ? { "X-CSRF-Token": csrf } : {} });
  expect(res.ok(), `${method} ${path}`).toBe(true);
  return (await res.json()) as Record<string, unknown>;
}

test("what Papers is set to is what an invoice prints, and the built-in look comes back", async ({ page, isMobile }) => {
  test.skip(isMobile, "both projects share one database; the phone layout is the next test");
  test.setTimeout(150_000);
  await login(page);
  const { items } = (await api(page, "GET", "/orders?pageSize=1")) as { items: Array<{ id: string; orderNumber: string }> };
  const order = items[0];
  test.skip(!order, "no order to print");

  try {
    await page.goto("/admin/settings?pane=papers", NAV);
    const pane = page.getByTestId("papers-pane");
    const example = pane.getByTestId("paper-example");
    await expect(example.getByText("SHIRT-BLK-L")).toBeVisible({ timeout: 30_000 });

    // ── the example follows each change before it is saved ──
    await pane.getByRole("switch", { name: "Product codes (SKU)" }).click();
    await expect(example.getByText("SHIRT-BLK-L")).toHaveCount(0);
    await pane.getByLabel("Note at the bottom").fill(NOTE);
    await expect(example.getByText(NOTE)).toBeVisible();

    // ── another paper keeps its own look ──
    await pane.getByRole("button", { name: "Vouchers" }).click();
    await expect(example.getByText("Purchase voucher")).toBeVisible();
    await expect(example.getByText(NOTE)).toHaveCount(0);

    await page.getByTestId("papers-save").click();
    await expect(page.getByTestId("papers-save")).toHaveCount(0, { timeout: 20_000 });

    // ── the real invoice ──
    await page.goto(`/admin/orders/${order!.id}/invoice`, NAV);
    await expect(page.getByText(order!.orderNumber).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("document-note")).toHaveText(NOTE);
    await expect(page.getByRole("columnheader", { name: "SKU" })).toHaveCount(0);
    await page.getByRole("button", { name: "80 mm" }).click();
    await expect(page.getByTestId("document-sheet")).toHaveAttribute("data-paper", "80mm");
    await expect(page.getByTestId("document-number")).toHaveText(order!.orderNumber);
    await expect(page.getByTestId("document-note")).toHaveText(NOTE);

    // ── back to the built-in look ──
    await page.goto("/admin/settings?pane=papers", NAV);
    await page.getByRole("button", { name: "Use the built-in look" }).click();
    await page.getByTestId("papers-save").click();
    await expect(page.getByTestId("papers-save")).toHaveCount(0, { timeout: 20_000 });
    await page.goto(`/admin/orders/${order!.id}/invoice`, NAV);
    await expect(page.getByRole("columnheader", { name: "SKU" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("document-note")).toHaveCount(0);
  } finally {
    await api(page, "PATCH", "/settings", { paperDesign: null });
  }
});

test("Papers fits the screen, every paper", async ({ page }) => {
  test.setTimeout(90_000);
  await login(page);
  await page.goto("/admin/settings?pane=papers", NAV);
  const pane = page.getByTestId("papers-pane");
  await expect(pane.getByTestId("paper-example")).toBeVisible({ timeout: 30_000 });
  for (const name of ["Invoices", "Vouchers", "Statements", "Payslips", "Receipts"]) {
    await pane.getByRole("button", { name }).click();
    await expect(pane.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over, name).toBeLessThanOrEqual(0);
  }
});
