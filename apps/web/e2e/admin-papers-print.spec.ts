import { test, expect } from "@playwright/test";

// A pay run prints one payslip to a page, with no blank page after the last. The run is made up in the browser, so
// nothing is posted to the books.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };

const slip = (id: string, name: string) => ({
  id, employee: { id, number: "EMP-001", name, designation: "Packer", payoutDetails: null }, daysPayable: 31, daysInPeriod: 31, gross: 19500, deductions: 2000, net: 17500,
  lines: [{ componentId: "basic", name: "Basic pay", kind: "EARNING", amount: 19500 }, { componentId: "advance", name: "Advance taken", kind: "DEDUCTION", amount: 2000 }],
  payment: { status: "UNPAID", movement: null },
});

test("payslips print one to a page", async ({ page, isMobile }) => {
  test.skip(isMobile, "paper has one size");
  test.setTimeout(90_000);
  await page.goto("/admin/login", NAV);
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/, NAV);
  const run = { id: "example", number: "PAY-2026-12", periodKey: "2026-12", payDate: "2026-12-31", status: "POSTED", payslips: [slip("a", "Salma Akter"), slip("b", "Rahim Uddin")] };
  await page.route("**/finance/payroll/runs/example", (route) => route.fulfill({ json: run }));
  await page.goto("/admin/finance/payroll/runs/example/payslips", NAV);
  await expect(page.getByTestId("payslip-document")).toHaveCount(2, { timeout: 30_000 });
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString("latin1");
  expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(2);
});
