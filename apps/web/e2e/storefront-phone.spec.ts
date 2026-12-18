import { test, expect, type Page } from "@playwright/test";

// ERP v2 wave 8: the shop on a 375px phone, in whichever theme this installation runs (STORE_THEME — run it once per
// brand). Every main page opens without a browser error or a failed API call, is never wider than the screen, and has
// no button or link partly cut off. Read-only: it only opens pages. Set STORE_SHOTS=<dir> to save a screenshot of each.

const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };
const SHOTS = process.env.STORE_SHOTS;
const FIXED = ["/", "/search?q=a", "/cart", "/wishlist", "/track-order", "/contact", "/faq", "/shipping-returns", "/privacy-policy", "/terms", "/account/login", "/account/register"];
/** Calls that reach a courier or gateway are blocked on every e2e run by the provider guard. */
const PROVIDER_CALLS = ["/api/courier/steadfast/balance"];

/** Buttons and links partly cut off: part of them on screen, part past the screen's edge, a clipping box, or the
 * unreachable start of a sideways scroller. Fully hidden ones (a carousel's other slides, a closed drawer) are fine. */
function findClipped() {
  const vw = document.documentElement.clientWidth;
  const out: string[] = [];
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("body button, body a[href], body [role=button]"))) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const style = getComputedStyle(el);
    if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) continue;
    if (el.closest("[aria-hidden=true], .sr-only, [inert], dialog:not([open])")) continue;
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
      const start = scroller.getBoundingClientRect().left - scroller.scrollLeft;
      if (r.left < start - 2 && r.right > start + 2) out.push(`"${label}" (starts ${Math.round(start - r.left)}px before its row)`);
      continue;
    }
    const box = clipper?.getBoundingClientRect();
    const left = Math.max(0, box?.left ?? 0);
    const right = Math.min(vw, box?.right ?? vw);
    const partlyVisible = r.right > left + 2 && r.left < right - 2;
    if (partlyVisible && (r.left < left - 2 || r.right > right + 2)) out.push(`"${label}" (${Math.round(r.left)}–${Math.round(r.right)} in ${Math.round(left)}–${Math.round(right)})`);
  }
  return [...new Set(out)].slice(0, 5);
}

async function check(page: Page, route: string, theme: string, failures: string[]) {
  const crashes: string[] = [];
  const serverErrors: string[] = [];
  const onCrash = (e: Error) => crashes.push(e.message.split("\n")[0]!.slice(0, 160));
  const onResponse = (r: { status(): number; url(): string }) => {
    if (r.status() >= 500 && r.url().includes("/api/") && !PROVIDER_CALLS.includes(new URL(r.url()).pathname)) serverErrors.push(`${r.status()} ${new URL(r.url()).pathname}`);
  };
  page.on("pageerror", onCrash);
  page.on("response", onResponse);
  try {
    await page.goto(route, NAV);
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const clipped = await page.evaluate(findClipped);
    const problems = [
      crashes.length > 0 && `browser error: ${crashes.join(" | ")}`,
      serverErrors.length > 0 && `server errors: ${serverErrors.join(", ")}`,
      extra > 1 && `page ${extra}px wider than the screen`,
      clipped.length > 0 && `cut off: ${clipped.join(", ")}`,
    ].filter(Boolean);
    if (problems.length) failures.push(`${route}: ${problems.join("; ")}`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${theme}${route.replace(/[/?=&]/g, "_")}.png` });
  } finally {
    page.off("pageerror", onCrash);
    page.off("response", onResponse);
  }
}

test.describe("the shop on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("every main page opens, fits the screen and cuts nothing off", async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "phone width only");
    test.setTimeout(20 * 60_000);
    const failures: string[] = [];
    await page.goto("/", NAV);
    const theme = (await page.locator("html").getAttribute("data-brand")) ?? "default";
    // One real category and one real product, from the home page's own links.
    const firstHref = async (prefix: string) =>
      page
        .locator(`a[href^="${prefix}"]`)
        .first()
        .getAttribute("href", { timeout: 5_000 })
        .catch(() => null);
    const product = await firstHref("/product/");
    const category = await firstHref("/category/");
    // …and that product's Bangla ad landing page (every product has one at /lp/<its slug>).
    const lp = product ? `/lp/${product.split("/").filter(Boolean).pop()}` : null;
    const routes = [...FIXED, ...(category ? [category] : []), ...(product ? [product] : []), ...(lp ? [lp] : [])];
    for (const route of routes) await check(page, route, theme, failures);
    expect(product, "the home page links to at least one product").toBeTruthy();
    expect(failures, failures.join("\n")).toEqual([]);
  });
});
