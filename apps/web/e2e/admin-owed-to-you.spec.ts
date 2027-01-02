import { test, expect, type Page } from "@playwright/test";

// Money › Bills to pay › Owed to you (docs/FINANCE_SIMPLE.md): who still has to pay, longest waiting first, with a call
// and the order one tap away. The figures are answered here, so the test reads the same on any database.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };

async function login(page: Page) {
  await page.goto("/admin/login", NAV);
  await expect(async () => {
    await page.getByLabel("Email").fill(adminEmail);
    await page.getByLabel("Password").fill(adminPassword);
    await page.waitForTimeout(500);
    await expect(page.getByLabel("Email")).toHaveValue(adminEmail, { timeout: 500 });
  }).toPass({ timeout: 60_000 });
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/, NAV);
}

const row = (n: number, name: string, amount: number, days: number, needsDecision = false) => ({ orderId: `order-${n}`, orderNumber: `AZ-100${n}`, customerName: name, customerPhone: "01700000000", amount, since: "2026-12-01", days, needsDecision });
const ANSWER = { currency: "BDT", courier: 12500, gateways: 840, notBanked: 0, customers: [row(1, "Rahima Khatun", 2450, 32), row(2, "Md. Shahriar Hossain Chowdhury", 600, 3, true)], withoutOrder: 90, paidAhead: [row(4, "Tanjila Akter", 500, 1)], toCustomers: [row(3, "Nusrat Jahan", 120, 2)] };
const NOTHING = { currency: "BDT", courier: 0, gateways: 0, notBanked: 0, customers: [], withoutOrder: 0, paidAhead: [], toCustomers: [] };

test("who owes you is one tap from what you owe", async ({ page }) => {
  test.setTimeout(240_000);
  let answer: object | null = ANSWER;
  await page.route("**/finance/owed-to-you", (route) => (answer ? route.fulfill({ json: answer }) : route.fulfill({ status: 500, json: { error: "Not now" } })));
  await login(page);

  await page.goto("/admin/finance/bills", NAV);
  await page.getByRole("button", { name: "Owed to you" }).click();
  await expect(page).toHaveURL(/view=in/, NAV);
  await expect(page.getByTestId("owed-total")).toContainText("16,480", NAV);
  const rows = page.getByTestId("owed-customers").getByTestId("owed-order");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Rahima Khatun");
  await expect(rows.first()).toContainText("for 32 days");
  await expect(rows.first().getByRole("link", { name: /Rahima Khatun.*2,450/ })).toHaveAttribute("href", "/admin/orders/order-1");
  await expect(rows.first().getByRole("link", { name: "Call Rahima Khatun" })).toHaveAttribute("href", "tel:01700000000");
  await expect(rows.nth(1)).toContainText("Courier brought less");
  await expect(page.getByTestId("owed-ahead")).toContainText("Tanjila Akter");
  await expect(page.getByTestId("owed-back")).toContainText("Nusrat Jahan");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  answer = NOTHING;
  await page.reload(NAV);
  await expect(page.getByTestId("owed-empty")).toBeVisible(NAV);

  answer = null;
  await page.reload(NAV);
  await expect(page.getByText("Couldn't load who owes you")).toBeVisible(NAV);
  // The page says it itself, so the line above every page doesn't say it again.
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(1);
  answer = ANSWER;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByTestId("owed-total")).toBeVisible(NAV);

  await page.getByRole("button", { name: "You owe", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Bills to pay", level: 1 })).toBeVisible(NAV);
});
