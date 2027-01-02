import { test, expect, type Page } from "@playwright/test";

// Reports › Custom › Send it to me (docs/OWN_REPORTS.md): a saved report is asked for, remembered, and stopped. Deletes the report it makes.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const apiBase = process.env.E2E_API_URL ?? "http://localhost:4000";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };

async function login(page: Page) {
  await page.goto("/admin/login", NAV);
  await expect(async () => {
    await page.getByLabel("Email").fill(adminEmail);
    await page.getByLabel("Password").fill(adminPassword);
    await expect(page.getByLabel("Email")).toHaveValue(adminEmail, { timeout: 1_000 });
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/dashboard/, { timeout: 20_000 });
  }).toPass({ timeout: 90_000 });
}
test("a saved report can be sent to me, and stopped", async ({ page, isMobile }) => {
  test.setTimeout(180_000);
  const name = `E2E report ${isMobile ? "phone" : "desk"}`;
  await login(page);
  const csrf = (await page.context().cookies()).find((c) => c.name === "csrf_token")?.value;
  const headers: Record<string, string> = csrf ? { "X-CSRF-Token": csrf } : {};
  // Its own mix of figures per project, so the two never meet the same saved report.
  const query = `g=district&m=orders_placed%2C${isMobile ? "orders_realised" : "orders_cancelled"}&p=yesterday`;
  const made = await page.request.post(`${apiBase}/api/v1/admin/views`, { data: { listKey: "reports", label: name, query }, headers });
  expect(made.ok(), await made.text()).toBe(true);
  const id = ((await made.json()) as { id: string }).id;
  try {
    // ── not saved, or without its own period: it says what to do ──
    await page.goto("/admin/analytics/custom?m=orders_placed", NAV);
    const row = page.getByTestId("report-schedule");
    await expect(row.getByText("Choose a period such as Yesterday")).toBeVisible({ timeout: 60_000 });
    await expect(row.getByLabel("Send it to me")).toBeDisabled();

    await page.goto(`/admin/analytics/custom?${query}&view=${id}`, NAV);
    await row.getByLabel("Send it to me").selectOption("day", { timeout: 60_000 });
    await expect(page.getByText(`${name} comes to your bell: every morning`)).toBeVisible();
    await page.reload(NAV);
    await expect(row.getByLabel("Send it to me")).toHaveValue("day", { timeout: 60_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await row.getByLabel("Send it to me").selectOption("");
    await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
  } finally {
    await page.request.delete(`${apiBase}/api/v1/admin/views/${id}`, { headers });
  }
});
