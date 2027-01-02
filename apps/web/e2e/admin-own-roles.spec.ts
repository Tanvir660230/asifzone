import { test, expect, type Page } from "@playwright/test";

// Team › Roles (docs/OWN_ROLES.md): the owner makes a role from a built-in one, gives it to somebody, and that person's
// console and the API both keep to it. The person and the role are removed from use at the end.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const apiBase = process.env.E2E_API_URL ?? "http://localhost:4000";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };
const RUN = Date.now().toString(36);
const ROLE = `Packer ${RUN}`;
const PERSON = { name: `Packer Person ${RUN}`, email: `packer-${RUN}@example.com`, password: "Packer-pass-123" };

async function login(page: Page, email: string, password: string) {
  await page.goto("/admin/login", NAV);
  // Typed again if the page was still waking up and dropped it.
  await expect(async () => {
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.waitForTimeout(500);
    await expect(page.getByLabel("Email")).toHaveValue(email, { timeout: 500 });
  }).toPass({ timeout: 60_000 });
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/, NAV);
}

async function api(page: Page, method: string, path: string, data?: unknown) {
  const csrf = (await page.context().cookies()).find((c) => c.name === "csrf_token")?.value;
  const res = await page.request.fetch(`${apiBase}/api${path}`, { method, data, headers: csrf ? { "X-CSRF-Token": csrf } : {} });
  return { status: res.status(), body: await res.json().catch(() => null) };
}

test("the owner makes a Packer role and gives it; that person can do only that", async ({ page, browser, isMobile }) => {
  test.skip(isMobile, "both projects share one database; the phone layout is the next test");
  test.setTimeout(180_000);
  await login(page, adminEmail, adminPassword);
  const invite = await api(page, "POST", "/auth/admin-invites", { name: PERSON.name, email: PERSON.email, role: "STAFF" });
  expect(invite.status).toBe(201);
  const accept = await (await browser.newContext()).request.post(`${apiBase}/api/auth/admin-invites/accept`, { data: { token: new URL(invite.body.acceptUrl).searchParams.get("token"), password: PERSON.password } });
  expect(accept.status()).toBe(201);
  const personId = ((await accept.json()) as { admin: { id: string } }).admin.id;

  try {
    // ── make it ──
    await page.goto("/admin/team", NAV);
    await page.getByRole("button", { name: "Make a role" }).click();
    const form = page.getByTestId("own-role-form");
    await expect(form.getByLabel("See products")).toBeChecked({ timeout: 30_000 }); // a copy of Staff
    await form.getByLabel("Start from").selectOption("NOTHING");
    await expect(page.getByTestId("own-role-save")).toBeDisabled();
    await form.getByLabel("Scan parcels out and back in").check();
    await form.getByLabel("Take orders, change them and move them along").check();
    await expect(form.getByLabel("See orders, calls and the packing list")).toBeChecked();
    await page.getByTestId("own-role-save").click();
    await expect(form.getByText("Give the role a name")).toBeVisible();
    await form.getByLabel("Name").fill(ROLE);
    await page.getByTestId("own-role-save").click();
    const row = page.getByTestId("own-role-row").filter({ hasText: ROLE });
    await expect(row).toContainText("3 of", { timeout: 20_000 });

    // ── give it ──
    await page.getByRole("button", { name: `Actions for ${PERSON.name}` }).click();
    await page.getByRole("menuitem", { name: "Edit name, email, role" }).click();
    await page.getByLabel("Role", { exact: true }).selectOption({ label: ROLE });
    await expect(page.getByTestId("role-summary")).toContainText("Scan parcels out and back in");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByTestId("team-table").getByRole("row").filter({ hasText: PERSON.email })).toContainText(ROLE, { timeout: 20_000 });
    await expect(row.getByRole("button", { name: `Delete ${ROLE}` })).toBeDisabled();

    // ── live with it ──
    const theirs = await (await browser.newContext()).newPage();
    const crashes: string[] = [];
    theirs.on("pageerror", (e) => crashes.push(e.message.split("\n")[0]!));
    await login(theirs, PERSON.email, PERSON.password);
    const menu = theirs.getByRole("navigation").first();
    await expect(menu.getByRole("link", { name: /Orders/ }).first()).toBeVisible({ timeout: 30_000 });
    await expect(menu.getByRole("link", { name: "Products" })).toHaveCount(0);
    await expect(menu.getByRole("link", { name: "Money & books" })).toHaveCount(0);
    await theirs.goto("/admin/orders", NAV);
    await expect(theirs.getByRole("heading", { name: "Orders" }).first()).toBeVisible({ timeout: 30_000 });
    expect((await api(theirs, "GET", "/customers/admin/stats")).status).toBe(403);
    expect((await api(theirs, "GET", "/auth/admins")).status).toBe(403);
    expect(crashes, crashes.join(" | ")).toEqual([]);
    await theirs.context().close();
  } finally {
    await api(page, "PATCH", `/auth/admins/${personId}`, { role: "STAFF" });
    await api(page, "PATCH", `/auth/admins/${personId}/active`, { isActive: false });
    const { ownRoles } = (await api(page, "GET", "/auth/admins")).body as { ownRoles: Array<{ id: string; name: string }> };
    for (const r of ownRoles.filter((o) => o.name === ROLE)) expect((await api(page, "DELETE", `/auth/own-roles/${r.id}`)).status).toBe(204);
  }
});

test("the role form fits the screen and asks before throwing ticks away", async ({ page }) => {
  test.setTimeout(90_000);
  await login(page, adminEmail, adminPassword);
  await page.goto("/admin/team", NAV);
  await page.getByRole("button", { name: "Copy Accountant" }).click();
  const form = page.getByTestId("own-role-form");
  await expect(form.getByLabel("See the books and money reports")).toBeChecked({ timeout: 30_000 });
  await expect(form.getByLabel("See orders, calls and the packing list")).not.toBeChecked();
  expect(await form.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await form.getByLabel("See products").check();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("discard-prompt")).toBeVisible();
  await page.getByTestId("discard-confirm").click();
  await expect(form).toHaveCount(0);
});
