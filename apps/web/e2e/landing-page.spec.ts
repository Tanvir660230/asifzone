import { test, expect, type Page } from "@playwright/test";

/** A product's ad landing page (/lp/[slug]): one page, no shop navigation, a Cash on Delivery order straight from it. */
const API = process.env.E2E_API_URL ?? "http://localhost:4000";

interface ApiVariant { id: string; size: string; color: string; stock: number }
interface ApiProduct { id: string; name: string; slug: string; trackInventory: boolean; variants: ApiVariant[] }

async function stockedProduct(): Promise<{ product: ApiProduct; variant: ApiVariant }> {
  const res = await fetch(`${API}/api/products/storefront?pageSize=50`);
  const items = ((await res.json()) as { items: ApiProduct[] }).items;
  const product = items.find((p) => p.variants.some((v) => v.stock > 2)) ?? items[0]!;
  return { product, variant: product.variants.find((v) => v.stock > 2) ?? product.variants[0]! };
}

async function stockOf(slug: string, variantId: string) {
  const res = await fetch(`${API}/api/products/slug/${slug}`);
  return ((await res.json()) as { product: ApiProduct }).product.variants.find((v) => v.id === variantId)!.stock;
}

function trackPageErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  return errors;
}

test.setTimeout(120_000);
test.use({ actionTimeout: 15_000 });

test.describe("product landing page", () => {
  test("is one focused page: product, promises, order form — no shop navigation", async ({ page }) => {
    const { product } = await stockedProduct();
    await page.goto(`/lp/${product.slug}`);
    await expect(page.getByRole("heading", { level: 1, name: product.name })).toBeVisible();
    await expect(page.getByTestId("landing-order-form")).toBeVisible();
    // The price is on the first screen, clear of the order bar (landing redesign 2026-12-25).
    await expect(page.getByTestId("landing-price")).toBeVisible();
    await expect(page.getByText("ক্যাশ অন ডেলিভারি").first()).toBeVisible();
    // Nothing to wander off into: no bag, no search, no menu.
    await expect(page.locator('a[href="/cart"]')).toHaveCount(0);
    await expect(page.getByRole("button", { name: /open menu|search/i })).toHaveCount(0);
    // Ads page, not a search result: the product page is the canonical one.
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test("an empty form says what is missing, in Bangla", async ({ page }) => {
    const { product, variant } = await stockedProduct();
    await page.goto(`/lp/${product.slug}`);
    if (new Set(product.variants.map((v) => v.size)).size > 1) await page.getByRole("button", { name: variant.size, exact: true }).first().click();
    if (new Set(product.variants.map((v) => v.color)).size > 1) await page.getByRole("button", { name: variant.color, exact: true }).first().click();
    await page.getByTestId("landing-submit").click();
    await expect(page.getByText("আপনার নাম লিখুন")).toBeVisible();
    // The one BD phone rule (2026-12-03) names what is wrong; a blank number is asked for.
    await expect(page.locator("#lp-phone-error")).toHaveText(/মোবাইল নম্বর লিখুন/);
    // District and thana are optional (2026-11-24): only the address is asked for.
    await expect(page.getByText(/বাসা, রোড ও এলাকার নাম লিখুন/)).toBeVisible();
    await expect(page.locator("#lp-district-error")).toHaveCount(0);
    await expect(page.locator("#lp-area-error")).toHaveCount(0);
  });

  test("a shopper orders Cash on Delivery from the page: total with delivery, confirmation, stock drops", async ({ page }) => {
    const errors = trackPageErrors(page);
    const { product, variant } = await stockedProduct();
    const before = variant.stock;

    await page.goto(`/lp/${product.slug}`);
    if (new Set(product.variants.map((v) => v.size)).size > 1) await page.getByRole("button", { name: variant.size, exact: true }).first().click();
    if (new Set(product.variants.map((v) => v.color)).size > 1) await page.getByRole("button", { name: variant.color, exact: true }).first().click();

    await page.getByLabel("আপনার নাম", { exact: true }).fill("Landing Tester");
    await page.getByLabel("মোবাইল নম্বর", { exact: true }).fill("01712345680");
    // One "থানা ও জেলা" box (2026-11-25): a thana searched in Bangla, its district comes with it.
    await page.getByLabel("থানা ও জেলা", { exact: true }).fill("ধানমন্ডি");
    await page.getByRole("option", { name: /ধানমন্ডি/ }).first().click();
    await page.getByLabel("পূর্ণ ঠিকানা", { exact: true }).fill("House 1, Road 2 (automated test order)");
    // The delivery charge and total come from the server quote once the district is known.
    await expect(page.getByTestId("landing-total")).toHaveText(/\d/);

    await page.getByTestId("landing-submit").click();
    await expect(page).toHaveURL(/\/order-confirmation\/.+/, { timeout: 30_000 });
    await expect(page.getByText(product.name).first()).toBeVisible();

    if (product.trackInventory) expect(await stockOf(product.slug, variant.id)).toBe(before - 1);
    expect(errors).toEqual([]);
  });

  test("orders with only a written address: no district or thana, the district is read from the address", async ({ page }) => {
    const errors = trackPageErrors(page);
    const { product, variant } = await stockedProduct();

    await page.goto(`/lp/${product.slug}`);
    if (new Set(product.variants.map((v) => v.size)).size > 1) await page.getByRole("button", { name: variant.size, exact: true }).first().click();
    if (new Set(product.variants.map((v) => v.color)).size > 1) await page.getByRole("button", { name: variant.color, exact: true }).first().click();

    await page.getByLabel("আপনার নাম", { exact: true }).fill("No District Tester");
    await page.getByLabel("মোবাইল নম্বর", { exact: true }).fill("01712345682");
    await page.getByLabel("পূর্ণ ঠিকানা", { exact: true }).fill("বাসা ৫, মিরপুর ১০, ঢাকা (automated test order)");
    await expect(page.getByTestId("landing-total")).toHaveText(/\d/);

    await page.getByTestId("landing-submit").click();
    await expect(page).toHaveURL(/\/order-confirmation\/.+/, { timeout: 30_000 });
    expect(errors).toEqual([]);
  });

  test("an order sent right after the address is written goes through in one tap (no 'price changed' detour)", async ({ page }) => {
    const errors = trackPageErrors(page);
    const { product, variant } = await stockedProduct();

    await page.goto(`/lp/${product.slug}`);
    if (new Set(product.variants.map((v) => v.size)).size > 1) await page.getByRole("button", { name: variant.size, exact: true }).first().click();
    if (new Set(product.variants.map((v) => v.color)).size > 1) await page.getByRole("button", { name: variant.color, exact: true }).first().click();

    await page.getByLabel("আপনার নাম", { exact: true }).fill("Fast Tap Tester");
    await page.getByLabel("মোবাইল নম্বর", { exact: true }).fill("01712345683");
    // Filled in one go (as phone autofill does) and sent at once — inside the pause before the shown quote follows
    // the address. The order must be priced for the address it carries, not refused as QUOTE_CHANGED.
    await page.getByLabel("পূর্ণ ঠিকানা", { exact: true }).fill("বাসা ৭, ধানমন্ডি, ঢাকা (automated test order)");
    await page.getByTestId("landing-submit").click();

    await expect(page).toHaveURL(/\/order-confirmation\/.+/, { timeout: 30_000 });
    expect(errors).toEqual([]);
  });

  test("ordering without a size opens a size popup, and picking one carries on with the order", async ({ page }) => {
    const res = await fetch(`${API}/api/products/storefront?pageSize=50`);
    const items = ((await res.json()) as { items: ApiProduct[] }).items;
    // A product with a real size choice (two or more sizes in stock), so nothing is pre-selected.
    const product = items.find((p) => new Set(p.variants.filter((v) => v.stock > 2).map((v) => v.size)).size > 1);
    test.skip(!product, "needs a product with two sizes in stock");
    const variant = product!.variants.find((v) => v.stock > 2)!;

    await page.goto(`/lp/${product!.slug}`);
    await page.getByLabel("আপনার নাম", { exact: true }).fill("Popup Tester");
    await page.getByLabel("মোবাইল নম্বর", { exact: true }).fill("01712345681");
    // One "থানা ও জেলা" box (2026-11-25): a thana searched in Bangla, its district comes with it.
    await page.getByLabel("থানা ও জেলা", { exact: true }).fill("ধানমন্ডি");
    await page.getByRole("option", { name: /ধানমন্ডি/ }).first().click();
    await page.getByLabel("পূর্ণ ঠিকানা", { exact: true }).fill("House 1, Road 2 (automated test order)");

    await page.getByTestId("landing-submit").click();
    const popup = page.getByTestId("landing-option-popup");
    await expect(popup).toBeVisible();
    await popup.getByRole("button", { name: variant.size, exact: true }).click();
    if (new Set(product!.variants.map((v) => v.color)).size > 1) await popup.getByRole("button", { name: variant.color, exact: true }).click();
    await popup.getByRole("button", { name: "এগিয়ে যান" }).click();
    await expect(page).toHaveURL(/\/order-confirmation\/.+/, { timeout: 30_000 });
  });

  test("shows more products, each opening its own landing page", async ({ page }) => {
    const { product } = await stockedProduct();
    await page.goto(`/lp/${product.slug}`);
    const more = page.getByRole("region", { name: "আরও পণ্য দেখুন" });
    await expect(more).toBeVisible();
    const first = more.locator('a[href^="/lp/"]').first();
    await expect(first).toBeVisible();
    expect(await more.locator(`a[href="/lp/${product.slug}"]`).count()).toBe(0);
  });

  test("an unknown product is a 404", async ({ page }) => {
    const res = await page.goto("/lp/this-product-does-not-exist");
    expect(res?.status()).toBe(404);
  });
});
