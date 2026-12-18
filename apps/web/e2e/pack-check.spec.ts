import { test, expect, type Page } from "@playwright/test";

// Two-scan pack (docs/superpowers/plans/2026-12-11-print-packing-programme.md, phase 4): with Check items on, the label
// opens the parcel, each sticker ticks a line, a wrong piece is flagged with "Send instead", and the order is packed only
// when the pieces match. The pack-scan endpoints come from page.route.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";

async function login(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/);
}

const line = (variantId: string, color: string, size: string, quantity: number, sku: string) => ({ variantId, productName: "Haven Sleeveless", color, size, quantity, codes: [sku] });

test.setTimeout(180_000);

test("check items: label opens the parcel, a wrong piece is swapped, packs when the pieces match", async ({ page }) => {
  let items = [line("v-black-xl", "Black", "XL", 1, "HS-BLK-XL"), line("v-black-l", "Black", "L", 1, "HS-BLK-L")];
  let packedWith: string[] | null = null;
  let swap: unknown = null;
  await page.route("**/api/orders/pack-scan/check", (route) =>
    route.fulfill({ json: { ok: true, message: "ORD-CHK · Rahim — scan 2 pieces", orderId: "o-chk", orderNumber: "ORD-CHK", customerName: "Rahim", items } }),
  );
  await page.route("**/api/orders/o-chk/pack-swap", async (route) => {
    swap = route.request().postDataJSON();
    items = [line("v-black-xl", "Black", "XL", 1, "HS-BLK-XL"), line("v-ash-l", "Ash", "L", 1, "HS-ASH-L")];
    await route.fulfill({ json: { ok: true, orderId: "o-chk", items } });
  });
  await page.route("**/api/orders/pack-scan", async (route) => {
    packedWith = route.request().postDataJSON().items ?? null;
    await route.fulfill({ json: { result: "ACCEPTED", message: "ORD-CHK packed", orderId: "o-chk", orderNumber: "ORD-CHK", previousStatus: "CONFIRMED" } });
  });

  await login(page);
  await page.goto("/admin/orders?f.queue=toPack");
  const bar = page.getByTestId("pack-scan");
  await expect(bar).toBeVisible();
  const toggle = bar.getByRole("switch", { name: "Check items before packing" });
  if ((await toggle.getAttribute("aria-checked")) !== "true") await toggle.click();

  const box = bar.getByRole("textbox");
  await box.fill("ORD-CHK");
  await box.press("Enter");
  const check = page.getByTestId("pack-check");
  await expect(check.getByTestId("pack-check-line")).toHaveCount(2);

  await box.fill("hs-blk-xl");
  await box.press("Enter");
  await expect(check.getByTestId("pack-check-line").first()).toContainText("1/1");

  await box.fill("HS-ASH-L");
  await box.press("Enter");
  await expect(check.getByTestId("pack-check-extra")).toContainText("HS-ASH-L");
  expect(packedWith).toBeNull();
  await check.screenshot({ path: `test-results/pack-check-open-${test.info().project.name}.png` });

  await check.getByRole("button", { name: /Send instead of Haven Sleeveless · Black · L/ }).click();
  await expect(bar.getByText("ORD-CHK packed")).toBeVisible();
  expect(swap).toEqual({ fromVariantId: "v-black-l", toCode: "HS-ASH-L" });
  expect(packedWith).toEqual(["hs-blk-xl", "HS-ASH-L"]);
  await expect(check).toHaveCount(0);
  await page.screenshot({ path: "test-results/pack-check.png" });
});
