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
  operations: ["policy", "confirmation", "dispatch", "courierFees"],
  shipping: ["payments", "tax", "rewards"],
};

test("every Settings pane draws its sections, and a section can discard an edit", async ({ page }) => {
  test.setTimeout(180_000);
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message.split("\n")[0]!));
  await login(page);

  for (const [pane, sections] of Object.entries(PANES)) {
    await page.goto(pane === "branding" ? "/admin/settings" : `/admin/settings?pane=${pane}`, NAV);
    for (const id of sections) await expect(page.locator(`#settings-section-${id}`), `${pane} › ${id}`).toBeVisible({ timeout: 30_000 });
    // each section has its own save row
    await expect(page.locator(".ui-settings-footer")).toHaveCount(sections.length);
  }

  await page.goto("/admin/settings", NAV);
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
