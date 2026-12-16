import { test, expect, type Page } from "@playwright/test";
import { NAV_NODES, isDynamicRoute } from "../lib/admin/navigation";

// ERP v2 wave 7: on a phone, no button or link on any listed admin page is cut off — pushed past the screen's edge or
// past a box that hides its overflow (a landing page's Edit button lost its first letters this way). Rows that scroll
// sideways on purpose (tab rows, chip rows, wide tables) are fine. Read-only: it only opens pages.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };
const PAGES = [...new Set(NAV_NODES.filter((n) => n.route && !isDynamicRoute(n.route) && n.kind !== "create").map((n) => n.route!.split("?")[0]!))]
  // full-screen tools with their own canvas
  .filter((r) => !r.startsWith("/admin/homepage"))
  .sort();

async function login(page: Page) {
  await page.goto("/admin/login", NAV);
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/, NAV);
}

/** Buttons and links whose box runs past the screen or past an ancestor that clips, outside any sideways scroller. */
function findClipped() {
  const vw = document.documentElement.clientWidth;
  const out: string[] = [];
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("main button, main a[href], main [role=button]"))) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const style = getComputedStyle(el);
    if (style.visibility === "hidden" || style.display === "none") continue;
    if (el.closest("[aria-hidden=true], .sr-only")) continue;
    let clipper: HTMLElement | null = null;
    let scroller: HTMLElement | null = null;
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const ox = getComputedStyle(a).overflowX;
      if (ox === "auto" || ox === "scroll") {
        scroller = a;
        break;
      }
      if ((ox === "hidden" || ox === "clip") && !clipper) clipper = a;
    }
    const label = (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().replace(/\s+/g, " ").slice(0, 40);
    if (scroller && !clipper) {
      // Inside a sideways scroller only spill past its *start* is lost: nothing scrolls left of scrollLeft 0.
      const start = scroller.getBoundingClientRect().left - scroller.scrollLeft;
      if (r.left < start - 2) out.push(`"${label}" (starts ${Math.round(start - r.left)}px before its row)`);
      continue;
    }
    const box = clipper?.getBoundingClientRect();
    const left = Math.max(0, box?.left ?? 0);
    const right = Math.min(vw, box?.right ?? vw);
    if (r.left < left - 2 || r.right > right + 2) {
      out.push(`"${label}" (${Math.round(r.left)}–${Math.round(r.right)} in ${Math.round(left)}–${Math.round(right)})`);
    }
  }
  return [...new Set(out)].slice(0, 5);
}

test.describe("admin on a phone — nothing cut off", () => {
  // the narrowest phone the admin promises to work on (CLAUDE.md: every UI works at 375px)
  test.use({ viewport: { width: 375, height: 812 } });
  test.describe.configure({ timeout: PAGES.length * 45_000 });

  test("no page is wider than the screen, and no button or link runs off it", async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "phone width only");
    await login(page);
    const failures: string[] = [];
    for (const route of PAGES) {
      await page.goto(route, NAV);
      await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
      await page.locator("h1").first().waitFor({ state: "visible", timeout: 15_000 }).catch(() => undefined);
      const clipped = await page.evaluate(findClipped);
      if (clipped.length) failures.push(`${route}: ${clipped.join(", ")}`);
      // and the page itself never scrolls sideways
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (extra > 1) failures.push(`${route}: the page is ${extra}px wider than the screen`);
    }
    expect(failures, failures.join("\n")).toEqual([]);
  });
});
