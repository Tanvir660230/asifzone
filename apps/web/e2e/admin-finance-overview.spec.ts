import { test, expect, type Browser, type Page } from "@playwright/test";

// Finance front door (2026-10-12 reorganisation): the Finance module opens on its Overview — figures that link to the page
// behind them, the setup checklist until the books are started, and a map of every finance page; the setup pages that
// had an API but no screen (Start the books, Account mapping, Activity log) open with their data.
//
// Read-only: run against any QA database (books started or not). E2E_API_URL must point at the API the web app talks to.

const OWNER = { email: process.env.SEED_ADMIN_EMAIL ?? "admin@example.com", password: process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!" };
const NAV = { timeout: 30_000 };

test.describe.configure({ mode: "serial" });
test.skip(({ browserName, isMobile }) => browserName !== "chromium" || isMobile, "desktop Chromium only (phones show the group as tabs, not a side list)");

async function login(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Password").fill(OWNER.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/, NAV);
  return page;
}

let owner: Page;
test.beforeAll(async ({ browser }) => {
  owner = await login(browser);
});

test("Money opens on the owner's overview; every other money and books page is in the folded map", async () => {
  await owner.goto("/admin/finance");
  await expect(owner.getByRole("heading", { name: "Money", level: 1 })).toBeVisible(NAV);
  await expect(owner.getByTestId("owner-month")).toBeVisible(NAV);
  await expect(owner.getByTestId("owner-money").getByRole("link", { name: /Cash, bank and bKash/ })).toHaveAttribute("href", "/admin/finance/accounts");
  await expect(owner.getByTestId("owner-todo").or(owner.getByTestId("owner-todo-empty"))).toBeVisible(NAV);
  await owner.getByTestId("owner-add").click();
  await expect(owner.getByTestId("quick-add-choices")).toBeVisible(NAV);
  await owner.keyboard.press("Escape");
  await owner.getByTestId("finance-map-fold").locator("summary").click();
  const map = owner.getByTestId("finance-map");
  // Money made simple: Money coming in, Profit and Books are groups of Money & books; supplier bills and dues sit under
  // Stock & buying, still listed here
  for (const group of ["Money & books", "Money & books › Money coming in", "Money & books › Books", "Money & books › Profit", "Stock & buying › Suppliers & bills", "Books setup"]) {
    await expect(map.getByRole("heading", { name: group, exact: true })).toBeVisible();
  }
  await map.getByRole("link", { name: /Start the books/ }).click();
  await expect(owner).toHaveURL(/\/admin\/finance\/opening$/, NAV);
  await expect(owner.getByRole("heading", { name: "Start the books" })).toBeVisible(NAV);
  await expect(owner.getByTestId("opening-posted").or(owner.getByTestId("opening-date-step"))).toBeVisible(NAV);
});

test("payments and courier pages sit in Money › Money coming in with the group's list beside them", async () => {
  await owner.goto("/admin/payments/transactions");
  await expect(owner.getByRole("heading", { name: "Customer payments" })).toBeVisible(NAV);
  const list = owner.getByRole("navigation", { name: "Money coming in" });
  await expect(list.getByRole("link", { name: "Steadfast check" })).toHaveAttribute("href", "/admin/finance/courier");
  await expect(list.getByRole("link", { name: "Refunds" })).toHaveAttribute("href", "/admin/payments/refunds");
  await list.getByRole("link", { name: "Gateway monitor" }).click();
  await expect(owner.getByRole("heading", { name: "Gateway monitor" })).toBeVisible(NAV);
});

test("Bills to pay lists everything owed in one place, and New pays a supplier or moves money", async () => {
  await owner.goto("/admin/finance");
  await expect(owner.getByTestId("owner-month")).toBeVisible(NAV);
  await owner.getByTestId("owner-add").click();
  const choices = owner.getByTestId("quick-add-choices");
  await expect(choices.getByTestId("quick-add-pay_supplier")).toBeVisible(NAV);
  await choices.getByTestId("quick-add-transfer").click();
  await expect(owner.getByRole("dialog", { name: "Move money" })).toBeVisible(NAV);
  await owner.keyboard.press("Escape");
  await owner.getByTestId("key-bills").click();
  await expect(owner).toHaveURL(/\/admin\/finance\/bills$/, NAV);
  await expect(owner.getByRole("heading", { name: "Bills to pay", level: 1 })).toBeVisible(NAV);
  await expect(owner.getByTestId("bills-total").or(owner.getByTestId("bills-empty"))).toBeVisible(NAV);
  const supplier = owner.getByTestId("bill-supplier").first();
  if (await supplier.count()) {
    await supplier.getByRole("button", { name: /^Pay / }).click();
    await expect(owner.getByRole("dialog")).toBeVisible(NAV);
    await owner.keyboard.press("Escape");
  }
});

test("account mapping and the activity log load", async () => {
  await owner.goto("/admin/finance/mappings");
  await expect(owner.getByRole("heading", { name: "Account mapping" })).toBeVisible(NAV);
  await expect(owner.getByTestId("mapping-revenue.merchandise")).toBeVisible(NAV);
  await owner.goto("/admin/finance/activity?view=events");
  await expect(owner.getByRole("heading", { name: "Activity log" })).toBeVisible(NAV);
  await expect(owner.getByTestId("event-row").first().or(owner.getByTestId("events-empty"))).toBeVisible(NAV);
});
