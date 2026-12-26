import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";

// Calling without typing (2026-12-26): find someone by name or by a number written any way, see what they ordered through
// the whole call, and ring them again with one tap when nobody picks up. A stand-in phone line answers the browser's SIP
// messages: every call rings and is then given up as unanswered.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";

test.use({ launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] }, permissions: ["microphone"] });

const api = process.env.E2E_API_URL ?? "http://localhost:4000";

function send(page: Page, path: string, body?: unknown, method = body ? "POST" : "GET") {
  return page.evaluate(
    async ({ url, body, method }) => {
      const csrf = document.cookie.match(/(?:^|;\s*)csrf_token=([^;]+)/)?.[1];
      const res = await fetch(url, {
        method,
        credentials: "include",
        headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID(), ...(csrf ? { "X-CSRF-Token": decodeURIComponent(csrf) } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      return res.json().catch(() => null);
    },
    { url: `${api}${path}`, body, method },
  );
}

/** A new order on a number of its own: two of one item. */
async function placeOrder(page: Page, name: string, phone: string): Promise<{ id: string; items: Array<{ productNameSnapshot: string }> }> {
  const catalog = (await send(page, "/api/products/storefront?pageSize=60")) as { items: Array<{ trackInventory: boolean; variants: Array<{ id: string; stock: number; isActive?: boolean }> }> };
  const variant = catalog.items.flatMap((p) => p.variants.filter((v) => v.isActive !== false && (!p.trackInventory || v.stock >= 3)))[0];
  expect(variant, "a product with stock").toBeTruthy();
  const placed = await send(page, "/api/orders/admin", {
    items: [{ variantId: variant!.id, quantity: 2 }],
    customerName: name,
    customerPhone: phone,
    shippingDivision: "Dhaka",
    shippingDistrict: "Dhaka",
    shippingArea: "Uttara",
    shippingAddressLine: "House 7, Road 8 (Playwright)",
    paymentMethod: "COD",
  });
  expect(placed.order, JSON.stringify(placed)).toBeTruthy();
  return placed.order;
}

/** Registers the browser, rings for a moment on every call, then "no answer". Returns the numbers dialled. */
async function standInLine(page: Page): Promise<string[]> {
  const dialled: string[] = [];
  await page.route(/\/api\/[^?]*phone-line(\?|$)/, (r) =>
    r.request().method() === "GET" ? r.fulfill({ json: { configured: true, websocketUrl: "wss://test.ipcall.bd/ws", domain: "test.ipcall.bd", extension: "100", password: "x" } }) : r.continue(),
  );
  await page.routeWebSocket("wss://test.ipcall.bd/ws", (ws: WebSocketRoute) => {
    ws.onMessage((raw) => {
      const text = raw.toString();
      const method = text.split(" ")[0]!;
      const header = (name: string) => text.match(new RegExp(`^${name}: .*$`, "im"))?.[0] ?? "";
      const reply = (status: string, extra: string[] = []) => {
        const to = header("To");
        const lines = [`SIP/2.0 ${status}`, header("Via"), header("From"), status.startsWith("100") || to.includes("tag=") ? to : `${to};tag=line`, header("Call-ID"), header("CSeq"), ...extra, "Content-Length: 0", "", ""];
        ws.send(lines.join("\r\n"));
      };
      if (method === "REGISTER") reply("200 OK", [`${header("Contact")};expires=300`]);
      else if (method === "INVITE") {
        dialled.push(text.match(/^INVITE sip:(\d+)@/)![1]!);
        reply("100 Trying");
        reply("180 Ringing");
        setTimeout(() => reply("480 Temporarily Unavailable"), 1_500);
      }
    });
  });
  return dialled;
}

/** Outside calling hours the panel asks first. */
async function ringing(page: Page) {
  const panel = page.getByTestId("call-panel");
  const anyway = panel.getByRole("button", { name: "Call anyway" });
  await expect(anyway.or(panel.getByText(/Connecting|Ringing|No answer/).first())).toBeVisible();
  if (await anyway.isVisible()) await anyway.click();
}

test("a customer found by a hyphenated +88 number is called, and called again with one tap", async ({ page }) => {
  const dialled = await standInLine(page);
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/, { timeout: 30_000 });

  const phone = `019${String(Date.now()).slice(-8)}`;
  const name = `Again ${Date.now().toString(36)}`;
  const order = await placeOrder(page, name, phone);
  const product = order.items[0]!.productNameSnapshot;

  try {
    await page.getByTestId("phone-menu").filter({ visible: true }).click();
    const menu = page.getByTestId("phone-menu-panel");
    await menu.getByTestId("dial-pad-input").fill(`+88 ${phone.slice(0, 5)}-${phone.slice(5)}`);
    const person = menu.getByTestId("call-person").first();
    await expect(person).toContainText(name);
    await expect(person).toContainText(product);
    await person.getByRole("button", { name: /^Call/ }).click();
    await ringing(page);

    const panel = page.getByTestId("call-panel");
    await expect(panel).toContainText(/Ringing|No answer/);
    // What they ordered is there while it rings, and still there once nobody picked up.
    await expect(panel.getByTestId("call-about")).toContainText(product);
    const again = panel.getByTestId("call-again");
    await expect(again).toBeVisible({ timeout: 15_000 });
    await expect(panel.getByTestId("call-about")).toContainText(product);
    await expect(panel).toContainText("No answer");

    await again.click();
    await ringing(page);
    await expect.poll(() => dialled).toEqual([phone, phone]);
    await expect(panel.getByTestId("call-again")).toBeVisible({ timeout: 15_000 });
    await panel.getByRole("button", { name: "Close" }).click();

    // Later, from the Phone menu: the last call is there with its button, nothing to type.
    await page.getByTestId("phone-menu").filter({ visible: true }).click();
    await expect(menu.getByTestId("call-person").first()).toContainText("No answer");
    await menu.getByTestId("call-person").first().getByRole("button", { name: /^Call again/ }).click();
    await ringing(page);
    await expect.poll(() => dialled.length).toBe(3);
  } finally {
    // Left behind, it would wait in the calling queue other suites work through.
    await send(page, `/api/orders/${order.id}`, undefined, "DELETE");
    await send(page, `/api/orders/${order.id}/permanent`, undefined, "DELETE");
  }
});
