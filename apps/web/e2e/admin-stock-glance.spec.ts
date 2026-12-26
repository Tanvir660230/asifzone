import { test, expect, type Page } from "@playwright/test";

// The top of the Stock page (owner 2026-12-25): how many pieces, what they are worth, where they are, every size and each
// day — the page shows the API's own figures, on a phone too. Read-only: it writes nothing.

const OWNER = { email: process.env.SEED_ADMIN_EMAIL ?? "admin@example.com", password: process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!" };
const API = process.env.E2E_API_URL ?? "http://localhost:4000";
const NAV = { timeout: 30_000 };
const n = (x: number) => x.toLocaleString("en-US");

interface Glance { pieces: { onShelf: number; freeToSell: number }; worth: { cost: number } | null; owned: { pieces: number }; days: Array<{ left: number }>; products: Array<{ onShelf: number; name: string; sizes: Array<{ sku: string; onShelf: number }> }> }

async function login(page: Page) {
  await page.goto("/admin/login?next=%2Fadmin%2Fstock");
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Password").fill(OWNER.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/stock/, NAV);
}

for (const width of [375, 1280]) {
  test(`stock at a glance at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 860 });
    await login(page);
    await expect(page.getByTestId("stock-glance-pieces")).toBeVisible(NAV);
    const g = (await (await page.request.get(`${API}/api/v1/finance/stock/glance`)).json()) as Glance;
    await expect(page.getByTestId("stock-glance-pieces")).toContainText(`${n(g.pieces.onShelf)} piece`);
    await expect(page.getByTestId("stock-glance-pieces")).toContainText(`${n(g.pieces.freeToSell)} free to sell`);
    if (g.owned.pieces > g.pieces.onShelf) await expect(page.getByTestId("stock-glance-places")).toContainText(`${n(g.owned.pieces)} pieces`);

    const size = g.products.find((p) => p.onShelf > 0)?.sizes.find((s) => s.onShelf > 0);
    test.skip(!size, "needs a product with pieces on the shelf");
    const cell = page.getByTestId(`stock-size-${size!.sku}`);
    await expect(cell).toContainText(n(size!.onShelf));
    await cell.click();
    await expect(page.getByTestId("stock-item-panel")).toBeVisible(NAV);

    // the days sit beside the list on a wide screen, under Activity on a phone
    if (width < 1280) {
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("stock-item-panel")).toBeHidden(NAV);
      await page.getByTestId("stock-view-activity").click();
      await expect(page.getByTestId("stock-day").first()).toContainText("Today");
      await expect(page.getByTestId("stock-day").first()).toContainText(n(Math.abs(g.days[0]!.left)));
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}
