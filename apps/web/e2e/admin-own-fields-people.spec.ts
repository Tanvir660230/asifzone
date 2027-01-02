import { test, expect, type Page } from "@playwright/test";

// The store's own fields on a supplier's and an employee's page (docs/OWN_FIELDS.md). The list, the record and what it holds
// are put in by the browser, so nothing is saved in the store; the API test covers saving.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };
const SHOTS = process.env.ADMIN_SHOTS;

const field = (id: string, name: string, place: string, more: object = {}) => ({ id, name, type: "text", place, choices: [], inList: false, newOrder: "no", onPacking: false, onInvoice: false, hidden: false, ...more });
const FIELDS = [field("fld_market01", "Market", "suppliers"), field("fld_holiday1", "Closed on", "suppliers"), field("fld_blood001", "Blood group", "employees")];
const SUPPLIER = { supplier: { id: "sup-x", code: "SUP-0099", displayName: "Karim Fabrics", paymentTermsDays: 0, currency: "BDT" }, currency: "BDT", asOf: "2027-01-02", balance: 0, openingDue: null, openBills: [], advances: [], unappliedCredits: [], allocations: [], statement: [] };
const EMPLOYEE = { employee: { id: "emp-x", number: "EMP-099", name: "Salma Akter", designation: "Packer", department: null, phone: null, payoutDetails: null, joinDate: "2026-01-01", leaveDate: null, notes: null, nidNumber: null, address: null, emergencyContactName: null, emergencyContactPhone: null, photoFileId: null, status: "ACTIVE", payItems: [], standard: { gross: 0, deductions: 0, net: 0 } }, files: [], adjustments: [], advances: [] };

async function login(page: Page) {
  await page.goto("/admin/login", NAV);
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/, NAV);
}

test("a supplier's and an employee's page show the store's own fields and let them be filled in", async ({ page }, info) => {
  test.setTimeout(180_000);
  const shot = async (name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-${name}.png` }); };
  const held: Record<string, Record<string, string>> = { suppliers: {}, employees: {} };
  const answer = (place: string) => ({ ownFields: FIELDS.filter((f) => f.place === place && held[place]![f.id]).map((f) => ({ id: f.id, name: f.name, value: held[place]![f.id], text: held[place]![f.id] })) });
  await page.route(/\/api\/own-fields$/, (route) => route.fulfill({ json: { fields: FIELDS, version: "x" } }));
  await page.route(/\/api\/own-fields\/(suppliers|employees)\/[a-z-]+$/, (route) => {
    const place = route.request().url().split("/").at(-2)!;
    if (route.request().method() === "PUT") Object.assign(held[place]!, route.request().postDataJSON().values);
    return route.fulfill({ json: answer(place) });
  });
  await page.route("**/api/v1/purchasing/suppliers/sup-x/account", (route) => route.fulfill({ json: SUPPLIER }));
  await page.route("**/api/v1/finance/payroll/employees/emp-x", (route) => route.fulfill({ json: EMPLOYEE }));
  await login(page);

  const card = page.getByTestId("own-fields");
  await page.goto("/admin/finance/payables/sup-x", NAV);
  await expect(card).toContainText("Nothing filled in yet.", { timeout: 60_000 });
  await card.getByTestId("own-fields-edit").click();
  // Only what belongs on a supplier is asked.
  await expect(card.getByLabel("Blood group")).toHaveCount(0);
  await card.getByLabel("Market").fill("Islampur");
  await shot("people-supplier-form");
  await card.getByTestId("own-fields-save").click();
  await expect(card.getByTestId("own-fields-save")).toHaveCount(0, { timeout: 30_000 });
  await expect(card).toContainText("Islampur");
  await shot("people-supplier");

  await page.goto("/admin/finance/payroll/employees/emp-x", NAV);
  await expect(card).toBeVisible({ timeout: 60_000 });
  await card.getByTestId("own-fields-edit").click();
  await card.getByLabel("Blood group").fill("B+");
  await card.getByTestId("own-fields-save").click();
  await expect(card).toContainText("B+");
  await card.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await shot("people-employee");

  await page.goto("/admin/settings?pane=fields", NAV);
  await expect(page.getByTestId("fields-suppliers").getByTestId("field-row")).toHaveCount(2, { timeout: 60_000 });
  // A supplier's field has no list, New order or paper to show on.
  await expect(page.getByTestId("fields-suppliers").getByText(/On the (list|invoice|packing sheet)/)).toHaveCount(0);
  await page.getByTestId("fields-suppliers").scrollIntoViewIfNeeded();
  await shot("people-settings");
});
