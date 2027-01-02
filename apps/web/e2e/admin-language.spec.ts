import { test, expect, type Page } from "@playwright/test";

// The console in Bangla (docs/ADMIN_LANGUAGE.md): one person picks it in their own menu, it is there from the first paint
// on the next page, and English is one tap away again. Put back to English at the end.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const apiBase = process.env.E2E_API_URL ?? "http://localhost:4000";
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

async function setLanguage(page: Page, language: "en" | "bn") {
  const csrf = (await page.context().cookies()).find((c) => c.name === "csrf_token")?.value;
  return page.request.put(`${apiBase}/api/v1/admin/language`, { data: { language }, headers: csrf ? { "X-CSRF-Token": csrf } : {} });
}

test("a person reads their own console in Bangla, and goes back to English", async ({ page }) => {
  test.setTimeout(600_000);
  await login(page);
  await setLanguage(page, "en");
  try {
    await page.goto("/admin/orders", NAV);
    const account = page.getByRole("button", { name: /^Account/ }).filter({ visible: true });
    await expect(account).toBeVisible(NAV);
    await expect(async () => {
      await account.click();
      await expect(page.getByRole("button", { name: "বাংলা" })).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 60_000 });
    await page.getByRole("button", { name: "বাংলা" }).click();
    await expect(page.getByRole("link", { name: "সব অর্ডার" }).first()).toBeVisible(NAV);

    // The server already writes the next page in Bangla.
    const html = await (await page.request.get("/admin/orders")).text();
    expect(html).toContain("অর্ডার");
    for (const [path, heading] of [["reviews", "রিভিউ"], ["return-requests", "রিটার্নের অনুরোধ"], ["coupons", "কুপন"], ["campaigns", "ক্যাম্পেইন"], ["flash-sales", "ফ্ল্যাশ সেল"], ["payments/attempts", "অনলাইন চেকআউট"], ["sms-notifications", "SMS জানানো"], ["team", "টিম"], ["marketing/landing-pages", "ল্যান্ডিং পেজ"], ["banners", "ব্যানার"], ["categories", "ক্যাটাগরি"], ["social-links", "সোশ্যাল লিংক"], ["catalog/types", "পণ্যের ধরন"], ["catalog/templates", "টেমপ্লেট"], ["catalog/attributes", "পণ্যের ঘর"], ["catalog/size-guides", "সাইজ গাইড"], ["catalog/courier-notes", "কুরিয়ারের নোট"], ["manufacturing/boms", "রেসিপি"], ["manufacturing/materials", "কাঁচামাল"], ["products/import", "ফাইল দিয়ে পণ্য আনা-নেওয়া"], ["audit-log", "কে কী বদলেছেন"], ["storage", "ফাইলের জায়গা"], ["system-health", "সিস্টেম ঠিক আছে কিনা"], ["finance/purchase-orders", "কেনার অর্ডার"], ["finance/suppliers", "সাপ্লায়ার"], ["finance/bills", "যা দিতে হবে"], ["finance/statements", "আর্থিক বিবরণী"], ["finance/journals", "জার্নাল"], ["finance/checks", "হিসাব ঠিক আছে কিনা"], ["finance/loans", "ঋণ"], ["finance/mappings", "অ্যাকাউন্ট মেলানো"], ["finance/center", "মালিকের সারাংশ"], ["orders/exchanges", "বদল"], ["orders/price-approvals", "দাম কমানোর অনুমতি"]] as const) {
      await page.goto(`/admin/${path}`, NAV);
      await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible(NAV);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
    }
    await page.goto("/admin/homepage", NAV);
    await expect(page.getByTestId("studio-save-status")).toContainText(/[\u0980-\u09FF]/, NAV);
    await page.goto("/admin/orders/new", NAV);
    await expect(page.getByRole("heading", { name: "নতুন অর্ডার", level: 1 })).toBeVisible(NAV);
    await expect(page.getByLabel("ফোন", { exact: true })).toBeVisible(NAV);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

    // What these two show whatever the store holds: a store with no customers or leads hides the rest.
    await page.goto("/admin/orders/incomplete", NAV);
    await expect(page.getByRole("heading", { name: "অসম্পূর্ণ অর্ডার" }).first()).toBeVisible(NAV);
    await page.goto("/admin/customers", NAV);
    await expect(page.getByPlaceholder("নাম, ফোন, ইমেইল বা অর্ডার")).toBeVisible(NAV);
    // A sentence with a figure or a date in it: "Last counted 2 Jan 2027", "0 free to sell".
    await page.goto("/admin/stock", NAV);
    await expect(page.getByTestId("stock-summary")).toHaveText(/শেষ গোনা \d|এখনও গোনা হয়নি/, NAV);
    await expect(page.getByTestId("stock-glance-pieces")).toContainText(/\dটা বিক্রি করা যাবে/, NAV);
    // Adding a product: the steps and what each asks for.
    await page.goto("/admin/products/new", NAV);
    await expect(page.getByTestId("wizard-step-basics")).toContainText("মূল তথ্য", NAV);
    await expect(page.getByLabel("পণ্যের নাম").first()).toBeVisible(NAV);
    // Settings: the list on the side (a phone's first page), a page's own words, and search in Bangla.
    await page.goto("/admin/settings", NAV);
    const find = page.getByPlaceholder("সেটিংস খুঁজুন").filter({ visible: true });
    await expect(async () => {
      await find.fill("ছাপার কাগজ");
      await expect(page.getByRole("link", { name: /ছাপার কাগজ/ }).filter({ visible: true })).toHaveCount(1, { timeout: 2_000 });
    }).toPass({ timeout: 60_000 });
    await page.goto("/admin/settings?pane=operations", NAV);
    await expect(page.getByRole("heading", { name: "দোকানের নিয়ম" })).toBeVisible(NAV);
    await page.goto("/admin/settings?pane=papers", NAV);
    await expect(page.getByRole("heading", { name: "আপনার ছাপার কাগজ" })).toBeVisible(NAV);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    // Reports: what each of these shows whatever the store sold.
    for (const [path, heading] of [["overview", "কী বদলেছে"], ["overview?view=overview", "ব্যবসার সারসংক্ষেপ"], ["sales", "বিক্রির খুঁটিনাটি"], ["operations", "কোন সময়ে কত অর্ডার"], ["products?view=products", "পণ্যের খুঁটিনাটি"], ["products?view=inventory", "স্টকের খুঁটিনাটি"], ["customers", "কাস্টমারের খুঁটিনাটি"], ["marketing?view=visitors", "ভিজিটরের হিসাব"], ["marketing?view=journey", "ভিজিটরের পথ"], ["custom", "নিজের মতো"]] as const) {
      await page.goto(`/admin/analytics/${path}`, NAV);
      await expect(page.getByRole("heading", { name: heading })).toBeVisible(NAV);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
    }
    await page.goto("/admin/orders/new", NAV);

    await expect(async () => {
      await account.click();
      await expect(page.getByRole("button", { name: "English" })).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 60_000 });
    await page.getByRole("button", { name: "English" }).click();
    await expect(page.getByRole("heading", { name: "New order", level: 1 })).toBeVisible(NAV);
  } finally {
    expect((await setLanguage(page, "en")).ok()).toBe(true);
  }
});
