import { test, expect, type Page } from "@playwright/test";

// What a form field looks like in the Store Console (docs/DESIGN_SYSTEM.md, "Fields"): typed text is regular weight in
// the field's own colours, never bold or tinted, and on a phone the field is tall enough for its 16px text.
// Read-only — it types into New order and never saves.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const NAV = { timeout: 30_000 };

async function login(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/, NAV);
}

test("a typed name reads as plain text in a field that fits it", async ({ page, isMobile }) => {
  await login(page);
  await page.goto("/admin/orders/new");
  const name = page.locator("#customerName");
  await expect(name).toBeVisible(NAV);
  await name.fill("Mohammad Rafiqul Islam");

  const look = await page.evaluate(() => {
    const field = document.querySelector<HTMLInputElement>("#customerName")!;
    const label = document.querySelector<HTMLLabelElement>('label[for="customerName"]')!;
    const empty = document.querySelector<HTMLInputElement>("#customerPhone")!;
    const f = getComputedStyle(field);
    return {
      height: field.getBoundingClientRect().height,
      weight: Number(f.fontWeight),
      size: parseFloat(f.fontSize),
      color: f.color,
      placeholder: getComputedStyle(empty, "::placeholder").color,
      labelSize: parseFloat(getComputedStyle(label).fontSize),
      autocomplete: field.autocomplete,
    };
  });

  expect(look.weight).toBe(400);
  // Typed text and the hint are different colours, so a filled field is never mistaken for an empty one.
  expect(look.color).not.toBe(look.placeholder);
  // The browser must not offer the staff member's own name for a customer.
  expect(look.autocomplete).toBe("off");
  if (isMobile) {
    expect(look.height).toBeGreaterThanOrEqual(44);
    expect(look.size).toBe(16);
    // The label stays close to the value's size: the typed name is not the one large thing on the screen.
    expect(look.size - look.labelSize).toBeLessThanOrEqual(2);
  } else {
    expect(look.height).toBe(34);
  }
});
