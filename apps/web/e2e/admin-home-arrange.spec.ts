import { test, expect, type Page } from "@playwright/test";

// docs/HOME_LAYOUT.md: each person arranges their own Home. Puts the built-in Home back at the end.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };
const SHOTS = process.env.ADMIN_SHOTS;

async function openArrange(page: Page) {
  await page.getByRole("button", { name: "Arrange", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Arrange Home" });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("a person hides and moves a Home card, it stays after a reload, and Reset brings the built-in Home back", async ({ page }, info) => {
  test.setTimeout(180_000);
  await page.goto("/admin/login", NAV);
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/, NAV);
  await page.getByTestId("home-focus-all").click();
  const last30 = page.getByRole("region", { name: "Last 30 days", exact: true });
  const targets = page.getByRole("region", { name: "This month's targets", exact: true });
  await expect(targets).toBeVisible({ timeout: 30_000 });

  let dialog = await openArrange(page);
  // A run that stopped half way may have left an arrangement behind.
  if (await dialog.getByRole("button", { name: "Reset", exact: true }).isVisible()) {
    await dialog.getByRole("button", { name: "Reset", exact: true }).click();
    await expect(dialog).toBeHidden();
    dialog = await openArrange(page);
  }
  await expect(last30).toBeVisible({ timeout: 30_000 });
  // What needs a person can be moved but has no switch.
  await expect(dialog.getByTestId("home-card-todo").getByRole("switch")).toHaveCount(0);
  await dialog.getByRole("switch", { name: "Show Last 30 days" }).click();
  await dialog.getByRole("button", { name: "Move Needs action now down" }).click();
  await expect(dialog.getByRole("listitem").nth(1)).toContainText("Needs action now");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-home-arrange.png` });
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(last30).toHaveCount(0);

  await page.reload(NAV);
  await expect(targets).toBeVisible({ timeout: 30_000 });
  await expect(last30).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-home-arranged.png` });

  dialog = await openArrange(page);
  await dialog.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(last30).toBeVisible({ timeout: 30_000 });
});
