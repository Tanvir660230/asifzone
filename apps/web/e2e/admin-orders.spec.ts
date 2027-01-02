import { test, expect, type Page } from "@playwright/test";

// The Orders workspace end to end (ORD-01 … ORD-29 UI paths). The spec creates its own order through the manual-order
// flow and removes it at the end (Trash → delete permanently), so it only ever touches the order it made. The API under
// test runs with live providers off and no courier keys (global-setup), so courier booking is not offered (Phase 12 D-4).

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

/** An admin API call with the session cookie and CSRF header — for asserting what the server itself refuses. */
function adminFetch(page: Page, path: string, method: string, body?: unknown) {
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
    { url: `${api}${path}`, method, body },
  );
}

const dialog = (page: Page) => page.getByRole("dialog").last();

test.describe("orders workspace", () => {
  test.beforeEach(async ({ page }) => login(page));

  test("list: summary, queues, multi-status, search and empty state", async ({ page }) => {
    await page.goto("/admin/orders");
    await expect(page.getByRole("heading", { name: "Orders", exact: true })).toBeVisible();
    // Queues with work waiting show as pills; the rest (COD always — it is a slice, not a to-do) wait under "More views".
    const quick = page.getByRole("group", { name: "Quick filters" });
    await quick.getByRole("button", { name: "More views" }).click();
    const moreViews = page.getByRole("menu", { name: "More views" });
    await expect(moreViews.getByRole("menuitem", { name: /Returns to review/ }).or(quick.getByRole("link", { name: /Returns to review/ }))).toBeVisible();

    // A quick filter shows as its pressed pill (no second chip repeating it — the pill turns it off).
    await moreViews.getByRole("menuitem", { name: /^COD(?! not)/ }).click();
    await expect(quick.getByRole("button", { name: /^COD(?! not)/ })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Remove filter COD" })).toHaveCount(0);

    // Multi-status: two status toggles, both pressed (the list sends statusIn).
    const statuses = page.getByRole("group", { name: /Filter by status/ });
    await statuses.getByRole("button", { name: /^Delivered/ }).click();
    await statuses.getByRole("button", { name: /^Packed/ }).click();
    await expect(statuses.getByRole("button", { name: /^Delivered/ })).toHaveAttribute("aria-pressed", "true");
    await expect(statuses.getByRole("button", { name: /^Packed/ })).toHaveAttribute("aria-pressed", "true");

    // "All" clears the statuses and the view.
    await statuses.getByRole("button", { name: /^All/ }).click();
    await expect(statuses.getByRole("button", { name: /^All/ })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("searchbox", { name: "Search orders" }).fill("zzz-no-such-order-zzz");
    await expect(page.locator(":text('No orders match these filters'):visible").first()).toBeVisible();
  });

  test("New order: what is missing is named beside the button, and the button comes after the price and payment", async ({ page }) => {
    await page.goto("/admin/orders/new");
    const create = page.getByTestId("create-order");
    await expect(create).toHaveText("Create order", { timeout: 30_000 });
    await expect(page.getByLabel("Email (optional)")).toBeHidden();
    await create.click();
    const problem = page.locator("aside").getByRole("alert");
    await expect(problem).toContainText("the phone, the name, the address");
    await page.getByLabel("Full name").fill("Karim");
    await expect(problem).not.toContainText("the name");

    const paid = await page.getByLabel(/Already paid/).boundingBox();
    const button = await create.boundingBox();
    expect(button!.y).toBeGreaterThan(paid!.y);

    // A field few orders need opens ready to type in.
    await page.getByRole("button", { name: "Add a note" }).click();
    await expect(page.getByLabel("Order notes (optional)")).toBeFocused();
  });

  test("full order lifecycle: create, follow-up, price, status, payment, refund, courier, bulk trash/restore/delete", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "one full pass is enough; mobile is covered by the responsive test");
    test.setTimeout(180_000);

    // ── ORD-17 manual order (server quote, same pipeline as checkout) ──
    await page.goto("/admin/orders/new");
    await page.getByLabel("Full name").fill("E2E Orders Workspace");
    await page.getByLabel("Phone").fill("01712345678");
    const area = page.getByRole("combobox", { name: "Area / Thana" });
    await area.click();
    await area.fill("Uttara");
    await area.press("Enter");
    await page.getByLabel("Address", { exact: true }).fill("House 1, Road 2");
    // Phone orders are created Confirmed by default (D24); this pass needs a Pending order for the follow-up hold.
    await page.getByLabel(/Customer confirmed on the call/).uncheck();

    const productSearch = page.getByRole("textbox", { name: "Search products to add" });
    await productSearch.fill("a");
    const sellable = page.getByRole("button", { name: /in stock|not stock-tracked/ }).and(page.locator(":enabled"));
    const results = page.locator("div.absolute > div > button");
    await expect(results.first()).toBeVisible();
    for (let i = 0; i < (await results.count()) && !(await sellable.first().isVisible().catch(() => false)); i++) await results.nth(i).click();
    await sellable.first().click();
    await expect(page.getByRole("button", { name: /Create order — .*\d/ })).toBeEnabled();
    await page.getByRole("button", { name: /Create order — / }).click();
    await expect(page).toHaveURL(/\/admin\/orders\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
    await expect(page.getByTestId("order-detail")).toBeVisible({ timeout: 30_000 });
    const orderId = page.url().split("/").pop()!;
    const orderNumber = (await page.getByRole("heading", { level: 1 }).textContent())!.trim();
    expect(orderNumber).toMatch(/^ORD-/);
    const detail = page.getByTestId("order-detail");

    // ── ORD-07 confirmation call (phase 3 call panel): a callback on a pending order, then clear it ──
    const followUp = page.getByTestId("order-call-panel");
    await followUp.getByRole("group", { name: "What happened on the call?" }).getByRole("button", { name: "More" }).click();
    await followUp.getByRole("group", { name: "What happened on the call?" }).getByRole("button", { name: "Call back later" }).click();
    await followUp.getByRole("button", { name: "+1 h" }).click();
    await followUp.getByRole("button", { name: "Save call" }).click();
    await expect(followUp.getByTestId("call-callback")).toContainText("Next call");
    await expect(followUp.getByText(/^1 call/)).toBeVisible();
    await followUp.getByRole("button", { name: "Clear callback" }).click();
    await expect(followUp.getByTestId("call-callback")).toHaveCount(0);

    // ── ORD-08 price adjustment (before any payment) ──
    const items = page.getByTestId("order-items");
    await items.getByRole("button", { name: "Adjust price" }).click();
    const priceDialog = page.getByRole("dialog", { name: "Adjust price" });
    await priceDialog.getByLabel(/Or type the amount/).fill("-10");
    await priceDialog.getByRole("button", { name: "Save new total" }).click();
    await expect(priceDialog).toHaveCount(0);
    await expect(items.getByText("Price adjustment", { exact: true })).toBeVisible();

    // ── ORD-05 status: only legal moves are offered; consequences shown before confirming ──
    await detail.getByRole("button", { name: "Change status" }).click();
    const menu = page.getByRole("menu", { name: `Move ${orderNumber} to` });
    await expect(menu.getByRole("menuitem", { name: "Confirmed" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Refunded" })).toHaveCount(0);
    await expect(menu.getByRole("menuitem", { name: "Returned" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    // A pending order's main button leads to the call; confirming without a call stays under Change status. On a phone
    // the pinned "Call & confirm" steps aside while the call card itself is on screen.
    await expect(detail.getByRole("button", { name: /Call & confirm/ }).or(detail.getByTestId("order-call-panel")).first()).toBeVisible();
    await detail.getByRole("button", { name: "Change status" }).click();
    await menu.getByRole("menuitem", { name: "Confirmed" }).click();
    await expect(dialog(page).getByText(/order confirmed.*SMS/)).toBeVisible();
    await dialog(page).getByLabel("Note for the timeline (optional)").fill("e2e: confirmed on call");
    await dialog(page).getByRole("button", { name: "Move to Confirmed" }).click();
    await expect(detail.getByText("Confirmed").first()).toBeVisible();
    await expect(page.getByTestId("order-timeline").getByText("e2e: confirmed on call")).toBeVisible();

    // The server rejects an illegal transition even if the UI is bypassed.
    const illegal = await adminFetch(page, `/api/orders/${orderId}/status`, "PATCH", { status: "REFUNDED" });
    expect(illegal.status).toBe(400);

    // ── ORD-11 / ORD-12 manual payment, then ORD-10 refund — figures come from the ledger ──
    const payments = page.getByTestId("order-payments");
    await payments.getByRole("button", { name: "Record a payment" }).click();
    await payments.getByLabel("Method").fill("bKash");
    await payments.getByRole("button", { name: "Record payment" }).click();
    await expect(payments.getByText(/\+.*Recorded by staff/)).toBeVisible();
    await expect(page.getByTestId("order-items").getByRole("button", { name: /Adjust price|Edit price adjustment/ })).toHaveCount(0); // paid → locked

    await payments.getByRole("button", { name: "Record a refund" }).click();
    await payments.getByLabel(/^Amount/).fill("5");
    await payments.getByLabel("Reason").fill("e2e partial refund");
    await payments.getByRole("button", { name: "Record refund" }).click();
    await dialog(page).getByRole("button", { name: "Record refund" }).click();
    await expect(payments.getByText("e2e partial refund")).toBeVisible();

    // ── B2: the next step stays at the top of the page while it scrolls ──
    await page.getByTestId("order-delivery").scrollIntoViewIfNeeded();
    await page.mouse.move(700, 500);
    await page.mouse.wheel(0, 2000);
    await expect(detail.getByRole("navigation", { name: "Order progress" })).not.toBeInViewport();
    await expect(page.getByTestId("order-next-step").getByRole("button", { name: "Mark packed" })).toBeInViewport();

    // ── ORD-13 courier: no courier is connected in this environment (Phase 12 D-4), so the order explains why it can't be
    // booked and where the keys go, instead of offering a Book button that would fail ──
    const delivery = page.getByTestId("order-delivery");
    await expect(delivery.getByText("Not booked with a courier yet.")).toBeVisible();
    await expect(delivery.getByRole("button", { name: /Book with/ })).toHaveCount(0);
    await expect(delivery.getByText(/isn.t connected to this store yet/)).toBeVisible();
    await expect(delivery.getByRole("link", { name: /Settings › Integrations/ })).toHaveAttribute("href", "/admin/settings?pane=integrations");

    // ── ORD-18 invoice ──
    const invoice = await page.context().newPage();
    await invoice.goto(`/admin/orders/${orderId}/invoice`);
    await expect(invoice.getByText(orderNumber).first()).toBeVisible();
    await invoice.close();

    // ── ORD-19 label: print-labels page receives the order ──
    await detail.getByRole("button", { name: "Label" }).click();
    await expect(page).toHaveURL(/\/admin\/orders\/print-labels/);
    await expect(page.getByText(orderNumber).first()).toBeVisible({ timeout: 20_000 });

    // ── ORD-14 / ORD-15 bulk: trash, restore, trash, delete permanently (typed confirmation) ──
    await page.goto("/admin/orders");
    await page.getByRole("searchbox", { name: "Search orders" }).fill(orderNumber);
    // Wait for the debounced search to apply — a filter change clears the selection by design.
    await expect(page.getByRole("button", { name: `Remove filter “${orderNumber}”` })).toBeVisible();
    await expect(page.locator('[data-testid="order-row"]:visible')).toHaveCount(1);
    const row = page.locator('[data-testid="order-row"]:visible', { hasText: orderNumber });
    await expect(row).toHaveCount(1);
    await row.getByRole("checkbox").check();
    const bar = page.getByRole("region", { name: /Actions for 1 selected orders/ });
    await expect(bar).toBeVisible();
    await bar.getByRole("button", { name: "Trash" }).click();
    await dialog(page).getByRole("button", { name: "Move to Trash" }).click();
    await expect(page.getByText(/1 order moved to trash/i)).toBeVisible();

    await page.getByRole("button", { name: "Trash", exact: true }).first().click();
    const trashed = page.locator('[data-testid="order-row"]:visible', { hasText: orderNumber });
    await expect(trashed).toHaveCount(1);
    await trashed.getByRole("checkbox").check();
    await page.getByRole("region", { name: /Actions for 1 selected/ }).getByRole("button", { name: "Restore" }).click();
    await dialog(page).getByRole("button", { name: "Restore" }).click();
    await expect(page.getByText(/1 order restored/i)).toBeVisible();

    // Back to active, trash again from the row menu, then delete permanently from Trash.
    await page.getByRole("button", { name: "Active", exact: true }).click();
    await page.locator('[data-testid="order-row"]:visible', { hasText: orderNumber }).getByRole("button", { name: `Actions for ${orderNumber}` }).click();
    await page.getByRole("menuitem", { name: "Move to Trash" }).click();
    await dialog(page).getByRole("button", { name: "Move to Trash" }).click();
    await page.getByRole("button", { name: "Trash", exact: true }).first().click();
    await page.locator('[data-testid="order-row"]:visible', { hasText: orderNumber }).getByRole("button", { name: `Actions for ${orderNumber}` }).click();
    await page.getByRole("menuitem", { name: "Delete permanently" }).click();
    const confirmDelete = dialog(page).getByRole("button", { name: "Delete forever" });
    await expect(confirmDelete).toBeDisabled();
    await dialog(page).getByRole("textbox").fill(orderNumber);
    await confirmDelete.click();
    await expect(page.getByText(`${orderNumber} permanently deleted`)).toBeVisible();
    expect((await adminFetch(page, `/api/orders/${orderId}`, "GET")).status).toBe(404);
  });

  test("return requests: status filter and deep link", async ({ page }) => {
    await page.goto("/admin/return-requests?status=ALL");
    await expect(page.getByRole("heading", { name: "Return requests" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Filter by review status" })).toBeVisible();
    await expect(page.getByRole("button", { name: "All", pressed: true })).toBeVisible();
  });

  test("parcels to receive: the old returns tab link opens Orders › Coming back (one list, P1.5 + Order Operations)", async ({ page }) => {
    await page.goto("/admin/return-requests?tab=parcels");
    await expect(page).toHaveURL(/\/admin\/orders\?.*queue=comingBack/);
  });

  test("responsive: cards below xl, no horizontal page scroll", async ({ page }) => {
    // Its own two orders (the lifecycle test deletes the one it made, and "Next order" needs a second): placed through the
    // admin API, removed at the end.
    const made = await page.evaluate(async (url) => {
      const csrf = document.cookie.match(/(?:^|;\s*)csrf_token=([^;]+)/)?.[1];
      const headers = { "Content-Type": "application/json", ...(csrf ? { "X-CSRF-Token": decodeURIComponent(csrf) } : {}) };
      const { items } = (await (await fetch(`${url}/api/products/storefront?pageSize=60`, { credentials: "include" })).json()) as {
        items: Array<{ trackInventory: boolean; variants: Array<{ id: string; stock: number; isActive?: boolean }> }>;
      };
      const variant = items.flatMap((p) => p.variants.filter((v) => v.isActive !== false && (!p.trackInventory || v.stock >= 3)))[0];
      const ids: string[] = [];
      for (let i = 0; i < 2 && variant; i++) {
        const res = await fetch(`${url}/api/orders/admin`, {
          method: "POST",
          credentials: "include",
          headers: { ...headers, "Idempotency-Key": `pw-responsive-${Date.now()}-${i}-${Math.random()}` },
          body: JSON.stringify({
            items: [{ variantId: variant.id, quantity: 1 }],
            customerName: "Responsive Tester",
            customerPhone: "01712345678",
            shippingDivision: "Dhaka",
            shippingDistrict: "Dhaka",
            shippingArea: "Uttara",
            shippingAddressLine: "House 1, Road 2 (Playwright)",
            paymentMethod: "COD",
          }),
        });
        const body = (await res.json().catch(() => null)) as { order?: { id: string } } | null;
        if (body?.order?.id) ids.push(body.order.id);
      }
      return ids;
    }, api);
    expect(made, "two orders to page through").toHaveLength(2);
    try {
      await responsiveChecks(page);
    } finally {
      for (const id of made) {
        await adminFetch(page, `/api/orders/${id}`, "DELETE");
        await adminFetch(page, `/api/orders/${id}/permanent`, "DELETE");
      }
    }
  });
});

async function responsiveChecks(page: Page) {
  await page.goto("/admin/orders");
  await expect(page.getByRole("heading", { name: "Orders", exact: true })).toBeVisible();
  const width = page.viewportSize()!.width;
  if (width < 1280) await expect(page.locator('[data-testid="order-card"]:visible').first()).toBeVisible();
  else await expect(page.locator('[data-testid="order-row"]:visible').first()).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  // The drawer opens from a row/card and steps to the next order.
  await page.locator('[data-testid="order-row"]:visible, [data-testid="order-card"]:visible').first().getByRole("button").first().click();
  await expect(page.getByTestId("order-detail")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Order details" })).toBeVisible();
  await page.getByRole("button", { name: "Next order" }).click();
  await expect(page.getByTestId("order-detail")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Order details" })).toHaveCount(0);
}
