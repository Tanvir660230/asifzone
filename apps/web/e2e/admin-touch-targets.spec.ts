import { test, expect, type Page } from "@playwright/test";

// Touch targets in the Store Console on a phone (docs/DESIGN_SYSTEM.md, "Phone"; globals.css "Touch targets"): a small
// button, switch, tab or row icon answers a finger 16px above and below its centre, and the larger area of one control
// never takes a tap aimed at the visible middle of another. Phone project only. Read-only — it never taps anything.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const NAV = { timeout: 30_000 };

const PAGES = ["/admin/customers", "/admin/categories", "/admin/orders", "/admin/audit-log", "/admin/products", "/admin/finance/expenses"];

async function login(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/, NAV);
}

function probe() {
  const CONTROL = "a[href], button, input, select, textarea, [role=button], [role=tab], [role=switch], summary";
  // The controls the shared rule covers; plain text links and form fields are sized by their own recipes.
  const COVERED = "button, [role=button], [role=tab], [role=switch]";
  const name = (el: Element) => ((el as HTMLElement).innerText || el.getAttribute("aria-label") || el.tagName).trim().slice(0, 30);
  // Only points clear of the bars pinned to the top and bottom of the screen.
  const clear = (x: number, y: number) => x > 2 && x < window.innerWidth - 2 && y > 120 && y < window.innerHeight - 80;
  const owner = (x: number, y: number) => document.elementFromPoint(x, y)?.closest(CONTROL) ?? null;
  const stolen: string[] = [];
  const unreachable: string[] = [];
  let checked = 0;
  for (const el of document.querySelectorAll<HTMLElement>(`main :is(${CONTROL})`)) {
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height || (el as HTMLButtonElement).disabled) continue;
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    if (!clear(x, y)) continue;
    checked++;
    const hit = document.elementFromPoint(x, y);
    const at = owner(x, y);
    const own = !!hit && (el.contains(hit) || hit.contains(el) || !!hit.closest("label")?.contains(el));
    if (!own && at !== el) stolen.push(`${name(el)} ← ${at ? name(at) : hit?.tagName}`);
    if (box.height < 43.5 && el.matches(COVERED) && !el.closest('[role="menu"], [role="listbox"]') && !el.matches('[class*="after:"]')) {
      for (const dy of [-16, 16]) {
        if (!clear(x, y + dy)) continue;
        const o = owner(x, y + dy);
        if (o !== el && !(o && el.contains(o))) unreachable.push(`${name(el)} @${dy}`);
      }
    }
  }
  return { checked, stolen, unreachable };
}

test.describe("admin on a phone — touch targets", () => {
  test.skip(({ isMobile }) => !isMobile, "touch screens only");

  test("small controls answer across 44px, and none takes another's tap", async ({ page }) => {
    test.setTimeout(180_000);
    await login(page);
    const failures: string[] = [];
    let total = 0;
    for (const route of PAGES) {
      await page.goto(route, NAV);
      await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
      await page.locator("h1").first().waitFor({ state: "visible", timeout: 15_000 }).catch(() => undefined);
      const result = await page.evaluate(probe);
      total += result.checked;
      for (const s of result.stolen) failures.push(`${route}: tap on "${s.split(" ← ")[0]}" goes to "${s.split(" ← ")[1]}"`);
      for (const u of result.unreachable) failures.push(`${route}: "${u}" does not answer`);
    }
    expect(total, "the pages rendered their controls").toBeGreaterThan(40);
    expect(failures, failures.join("\n")).toEqual([]);
  });
});
