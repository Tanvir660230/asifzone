import { test, expect, type Page } from "@playwright/test";

// ERP v2 wave 7: the Settings page was split into a file per pane. Every pane still draws all of its sections, and a
// section still knows when it has unsaved changes and can discard them. Read-only: nothing is saved.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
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
  operations: ["policy", "exchanges", "productOrder", "confirmation", "dispatch", "courierFees", "production", "features"],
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
