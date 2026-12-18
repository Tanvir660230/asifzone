import { test, expect, type Page } from "@playwright/test";

// ERP OS W5 P1: a production run for clothing, started from Production home on a phone or a computer — pieces by size,
// a new tailor added from the form, and the making rate turned into a planned cost. Saves a DRAFT run only: nothing moves
// stock, money or the books until a run is approved.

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

test("a production run with a new tailor and a rate per piece is planned, approved and its pieces cut", async ({ page }) => {
  test.setTimeout(180_000);
  await login(page);
  await page.goto("/admin/manufacturing/home", NAV);
  await page.getByTestId("production-action-new-production-run").click();
  await expect(page).toHaveURL(/production-orders\?new=1/, NAV);
  const dialog = page.getByRole("dialog", { name: "New production run" });
  await expect(dialog).toBeVisible({ timeout: 60_000 });
  // A store's first run sets manufacturing up from the form (accounts and cost categories; idempotent).
  const setUp = dialog.getByTestId("mfg-setup");
  if (await setUp.waitFor({ timeout: 5_000 }).then(() => true, () => false)) {
    await setUp.click();
    await expect(setUp).toBeHidden({ timeout: 60_000 });
  }

  // Any finished, stock-tracked product will do.
  const search = dialog.getByRole("searchbox", { name: "Product" });
  let picked = false;
  for (const term of ["pa", "ca", "sh", "ja", "t-", "ze", "ro"]) {
    await search.first().fill(term);
    const option = dialog.getByTestId("product-option").first();
    if (await option.waitFor({ timeout: 8_000 }).then(() => true, () => false)) { await option.click(); picked = true; break; }
  }
  test.skip(!picked, "No stock-tracked product in this database");

  await dialog.locator('[data-testid^="qty-"]').first().fill("10");
  await expect(dialog.getByTestId("grid-total")).toHaveText("10");

  const tailor = `E2E Tailor ${Date.now()}`;
  await dialog.getByLabel("Made by").selectOption("__NEW__");
  await dialog.getByTestId("new-producer").getByLabel("Name").fill(tailor);
  await dialog.getByTestId("np-save").click();
  await expect(dialog.getByLabel("Made by")).toHaveValue(/.+/, { timeout: 30_000 });
  await expect(dialog.getByLabel("Made by").locator("option:checked")).toContainText(tailor);

  await dialog.getByTestId("mo-rate").fill("120");
  await expect(dialog.getByText(/10 pcs × 120/)).toBeVisible();

  await dialog.getByTestId("save-mo").click();
  await expect(page).toHaveURL(/production-orders\/[^/?]+$/, NAV);
  await expect(page.getByText(tailor).first()).toBeVisible({ timeout: 30_000 });

  // W5 P2: approve, then record progress — 10 pieces cut. Stock doesn't change until delivery.
  const stages = page.getByTestId("production-stages");
  await expect(stages.getByText("Approve the plan to record progress.")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("mo-approve").click();
  await expect(page.getByTestId("mo-status")).toHaveText(/approved/i, { timeout: 30_000 });
  await stages.getByTestId("stage-move-0").click();
  const move = page.getByRole("dialog", { name: /Move to/ });
  await expect(move.getByTestId("stage-qty")).toHaveValue("10");
  await move.getByTestId("stage-move-save").click();
  await expect(move).toBeHidden({ timeout: 30_000 });
  const rows = stages.getByTestId("stage-row");
  await expect(rows.nth(0).getByTestId("stage-count")).toHaveText("0"); // not started
  await expect(rows.nth(1).getByTestId("stage-count")).toHaveText("10"); // first stage

  // W5 P3: the tailor's account lists the run with its 10 pieces still due.
  await page.getByTestId("mo-producer-link").click();
  await expect(page.getByRole("heading", { name: tailor })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("producer-run")).toHaveCount(1);
  await expect(page.getByText("Pieces still due").locator("..")).toContainText("10");
});
