import { test, expect, type Page } from "@playwright/test";

// Settings › Change history (docs/modules/configuration): a saved change shows with its old and new value and who saved it,
// "Put back" previews and restores the old value through the normal save, and the form shows it after a reload. The test
// changes only the store tagline and leaves it as it found it.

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

test("a saved setting shows in Change history and can be put back", async ({ page }) => {
  test.setTimeout(180_000);
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message.split("\n")[0]!));
  await login(page);

  await page.goto("/admin/settings?pane=branding", NAV);
  const tagline = page.locator("#tagline");
  await expect(tagline).toBeVisible({ timeout: 30_000 });
  const original = await tagline.inputValue();
  const edited = `History check ${Date.now()}`;
  const store = page.locator("#settings-section-store");
  await tagline.fill(edited);
  await store.getByRole("button", { name: "Save changes" }).click();
  await expect(store.getByText("Up to date")).toBeVisible({ timeout: 30_000 });

  await page.goto("/admin/settings?pane=history", NAV);
  const first = page.getByTestId("settings-history-item").first();
  await expect(first).toBeVisible({ timeout: 30_000 });
  await expect(first.getByRole("link", { name: "Tagline" })).toBeVisible();
  await expect(first.getByText(edited)).toBeVisible();

  await first.getByRole("button", { name: "Put back" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Put this change back?")).toBeVisible();
  await expect(dialog.getByText(`Now ${edited}`)).toBeVisible();
  await dialog.getByRole("button", { name: "Put back" }).click();

  // The put-back is a new entry on top; the original change is still listed under it.
  await expect(page.getByTestId("settings-history-item").first().getByText("Restored", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("settings-history-item").nth(1).getByText(edited)).toBeVisible();

  await page.goto("/admin/settings?pane=branding", NAV);
  await expect(page.locator("#tagline")).toHaveValue(original, { timeout: 30_000 });
  expect(crashes, crashes.join(" | ")).toEqual([]);
});

test("Settings history is in the settings list", async ({ page, isMobile }) => {
  test.setTimeout(120_000);
  await login(page);
  await page.goto("/admin/settings", NAV);
  const list = isMobile ? page.getByTestId("settings-home") : page.getByRole("navigation", { name: "Settings", exact: true });
  await list.getByRole("link", { name: /Settings history/ }).click();
  await expect(page).toHaveURL(/pane=history/, NAV);
  await expect(page.getByRole("heading", { name: "Change history" }).first()).toBeVisible({ timeout: 30_000 });
});
