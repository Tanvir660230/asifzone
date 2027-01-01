import { test, expect, type Page } from "@playwright/test";

// ERP v2 wave 7: the Settings page was split into a file per pane. Every pane still draws all of its sections, and a
// section still knows when it has unsaved changes and can discard them. Read-only: nothing is saved.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const apiBase = process.env.E2E_API_URL ?? "http://localhost:4000";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };

async function login(page: Page) {
  await page.goto("/admin/login", NAV);
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/, NAV);
}

const PANES: Record<string, string[]> = {
  branding: ["store", "seo", "newsletter"],
  contact: ["contact", "contactOptions", "identity"],
  operations: ["policy", "exchanges", "productOrder", "confirmation", "dispatch", "alerts", "buying", "courierFees", "production", "features"],
  shipping: ["payments", "tax", "rewards"],
};

test("every Settings pane draws its sections, and a section can discard an edit", async ({ page }) => {
  test.setTimeout(180_000);
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message.split("\n")[0]!));
  await login(page);

  for (const [pane, sections] of Object.entries(PANES)) {
    await page.goto(`/admin/settings?pane=${pane}`, NAV);
    for (const id of sections) await expect(page.locator(`#settings-section-${id}`), `${pane} › ${id}`).toBeVisible({ timeout: 30_000 });
    // each section has its own save row
    await expect(page.locator(".ui-settings-footer")).toHaveCount(sections.length);
  }

  await page.goto("/admin/settings?pane=branding", NAV);
  const store = page.locator("#settings-section-store");
  const tagline = page.locator("#tagline");
  await expect(tagline).toBeVisible({ timeout: 30_000 });
  const before = await tagline.inputValue();
  await tagline.fill(`${before} (edited)`);
  await expect(store.getByText("Unsaved changes")).toBeVisible();
  await store.getByRole("button", { name: "Discard" }).click();
  await expect(store.getByText("Up to date")).toBeVisible();
  await expect(tagline).toHaveValue(before);

  expect(crashes, crashes.join(" | ")).toEqual([]);
});

test("Reasons: an own reason is added, kept, and put back from the history", async ({ page, isMobile }) => {
  test.skip(isMobile, "both projects share one database; the phone layout is covered by the next test");
  test.setTimeout(120_000);
  await login(page);
  await page.goto("/admin/settings?pane=reasons", NAV);
  const card = page.getByTestId("reasons-cancel");
  await expect(card.getByTestId("reason-row").first()).toBeVisible({ timeout: 30_000 });
  const rows = await card.getByTestId("reason-row").count();
  const words = `E2E abroad ${Date.now() % 100_000}`;

  await card.getByTestId("reason-add").click();
  await expect(card.getByTestId("reasons-save")).toBeDisabled();
  await card.getByLabel("New reason").last().fill(words);
  await expect(card.getByText(`Choose what "${words}" counts as`)).toBeVisible();
  await card.getByLabel(`What ${words} counts as in reports`).selectOption({ label: "Said no" });
  await card.getByTestId("reasons-save").click();
  await expect(card.getByTestId("reasons-save")).toHaveCount(0);

  await page.reload(NAV);
  await expect(card.getByTestId("reason-row")).toHaveCount(rows + 1, { timeout: 30_000 });
  await expect(card.getByRole("switch", { name: `Show ${words} to staff` })).toBeChecked();

  // Put back: switched off, not lost.
  await page.getByTestId("reasons-history-restore").first().click();
  await page.getByRole("button", { name: "Put back", exact: true }).last().click();
  await expect(card.getByRole("switch", { name: `Show ${words} to staff` })).not.toBeChecked({ timeout: 30_000 });
});

test("Reasons fit a phone: every list opens and nothing is cut off", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);
  await page.goto("/admin/settings?pane=reasons", NAV);
  await expect(page.getByTestId("reasons-pane")).toBeVisible({ timeout: 30_000 });
  for (const list of ["hold", "lead", "callback", "price", "not_delivered"]) {
    const card = page.getByTestId(`reasons-${list}`);
    await card.getByRole("button", { expanded: false }).first().click();
    await expect(card.getByTestId("reason-row").first()).toBeVisible();
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("Tags: the owner makes one, puts it on an order, and filters Orders by it", async ({ page, isMobile }) => {
  test.skip(isMobile, "both projects share one database; the phone layout is checked below");
  test.setTimeout(120_000);
  await login(page);
  await page.goto("/admin/settings?pane=tags", NAV);
  const pane = page.getByTestId("tags-pane");
  await expect(pane.getByTestId("tag-add")).toBeVisible({ timeout: 30_000 });
  const name = `E2E tag ${Date.now() % 100_000}`;
  await pane.getByTestId("tag-add").click();
  await expect(pane.getByTestId("tags-save")).toBeDisabled();
  await pane.getByLabel("Tag name").last().fill(name);
  await pane.getByTestId("tags-save").click();
  await expect(pane.getByTestId("tags-save")).toHaveCount(0);

  await page.goto("/admin/orders", NAV);
  const row = page.getByTestId("order-row").first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.getByRole("checkbox").first().check();
  await page.getByTestId("own-tag-button").first().click();
  await page.getByRole("checkbox", { name }).click();
  await expect(page.getByRole("checkbox", { name })).toBeChecked({ timeout: 15_000 });
  await expect(page.getByTestId("order-row").filter({ hasText: name })).toHaveCount(1);

  // The filter lists only that order, and its chip says the tag's name.
  const tags = (await (await page.request.get(`${apiBase}/api/own-tags`)).json()) as { tags: Array<{ id: string; name: string }> };
  await page.goto(`/admin/orders?f.tag=${tags.tags.find((t) => t.name === name)!.id}`, NAV);
  await expect(page.getByTestId("order-row")).toHaveCount(1, { timeout: 30_000 });
  await expect(page.getByText(`Tag: ${name}`)).toBeVisible();
});

test("Tags fit a phone", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);
  await page.goto("/admin/settings?pane=tags", NAV);
  await page.getByTestId("tag-add").click({ timeout: 30_000 });
  await expect(page.getByTestId("tag-row").last()).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("Settings is one list: beside every settings page on a computer, the first screen on a phone", async ({ page, isMobile }) => {
  test.setTimeout(120_000);
  await login(page);
  await page.goto("/admin/settings", NAV);
  if (isMobile) {
    // The phone opens on the list; a row opens its page, which has a way back.
    const home = page.getByTestId("settings-home");
    await expect(home.getByRole("link", { name: /Delivery zones/ })).toBeVisible({ timeout: 30_000 });
    await home.getByRole("link", { name: /Orders & delivery/ }).click();
    await expect(page.locator("#settings-section-policy")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("link", { name: "All settings" })).toBeVisible();
  } else {
    // No tab row on top: one grouped list beside the page, the open page marked, and it stays on the other settings pages.
    const rail = page.getByRole("navigation", { name: "Settings", exact: true });
    await expect(rail.getByRole("link", { name: "Store & branding" })).toHaveAttribute("aria-current", "page", { timeout: 30_000 });
    await expect(page.getByRole("navigation", { name: /Settings pages/ })).toHaveCount(0);
    await rail.getByRole("link", { name: "Delivery zones" }).click();
    await expect(page).toHaveURL(/\/admin\/settings\/delivery-zones/, NAV);
    await expect(rail.getByRole("link", { name: "Delivery zones" })).toHaveAttribute("aria-current", "page");
    await page.getByRole("searchbox", { name: "Find a setting" }).fill("steadfast");
    await expect(rail.getByRole("link", { name: "Integrations" })).toBeVisible();
    await expect(rail.getByRole("link", { name: "Delivery zones" })).toHaveCount(0);
  }
});

test("Warnings: a number is saved, and one out of range is refused in place", async ({ page, isMobile }) => {
  test.skip(isMobile, "both projects share one store's settings");
  await login(page);
  await page.goto("/admin/settings?pane=operations", NAV);
  const card = page.locator("#settings-section-alerts");
  const field = card.getByLabel(/Two orders from one phone/);
  await expect(field).toBeVisible({ timeout: 30_000 });
  const before = await field.inputValue();
  await field.fill("999");
  await card.getByRole("button", { name: /^Save/ }).click();
  await expect(card.getByText("At most 336 hours")).toBeVisible();
  await field.fill(before === "72" ? "60" : "72");
  await card.getByRole("button", { name: /^Save/ }).click();
  await expect(card.getByText("Up to date")).toBeVisible({ timeout: 15_000 });
  await page.reload(NAV);
  await expect(field).toHaveValue(before === "72" ? "60" : "72", { timeout: 30_000 });
  await field.fill(before);
  await card.getByRole("button", { name: /^Save/ }).click();
  await expect(card.getByText("Up to date")).toBeVisible({ timeout: 15_000 });
});
