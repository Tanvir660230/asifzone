import { test, expect } from "@playwright/test";

// Recording goods (docs/MATERIALS_PURCHASING.md): the bill's unit count is asked only when there is something to add up, says
// at once whether it matches, and the two ways in (from the bill, or counted on the phone) lead to each other. Saves nothing.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };
const SHOTS = process.env.ADMIN_SHOTS;

test("Record purchase checks the bill's units only for several items, and links to counting the delivery", async ({ page }, info) => {
  test.setTimeout(180_000);
  await page.goto("/admin/login?next=%2Fadmin%2Fstock%2Fpurchases%2Fnew", NAV);
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Record purchase", level: 1 })).toBeVisible({ timeout: 60_000 });
  const units = page.getByTestId("bought-document-total");

  // Nothing typed yet: the other way in is offered, and comes back here.
  await page.getByTestId("bought-count-instead").getByRole("link").click();
  const count = page.getByRole("dialog", { name: "Count delivery" });
  await expect(count).toBeVisible({ timeout: 60_000 });
  await count.getByTestId("goods-in-bill-instead").click();
  await expect(page.getByRole("heading", { name: "Record purchase", level: 1 })).toBeVisible({ timeout: 60_000 });

  // A product with sizes, one size filled: a single number, so no unit count.
  const choices = page.getByTestId("bought-choices").getByRole("button");
  await expect(choices.first()).toBeVisible();
  await choices.first().click();
  await expect(page.getByTestId("bought-count-instead")).toHaveCount(0);
  const line = (n: number) => page.getByTestId("bought-line").nth(n);
  const qty = (n: number) => line(n).getByTestId("bought-qty").or(line(n).getByTestId("bought-grid").getByRole("textbox")).first();
  await qty(0).fill("3");
  await expect(units).toHaveCount(0);

  // A second item: now it is asked, and answers while it is typed.
  await choices.first().click();
  await qty(1).fill("4");
  await expect(units).toBeVisible();
  await units.fill("9");
  await expect(page.getByText("The items add up to 7, the bill says 9")).toBeVisible();
  if (SHOTS) await units.evaluate((e) => e.scrollIntoView({ block: "center" })).then(() => page.screenshot({ path: `${SHOTS}/${info.project.name}-units-wrong.png` }));
  await units.fill("7");
  await expect(page.getByTestId("bought-units-match")).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-units-match.png` });
});
