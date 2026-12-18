import { test, expect, type Page } from "@playwright/test";
import { NAV_NODES, isDynamicRoute } from "../lib/admin/navigation";

// ERP v2 wave 1: open every page the admin menu lists, as the owner, and prove each one draws — no page error boundary,
// no uncaught error in the browser, a page title, and no request the page needed answering 5xx. Read-only: it only opens
// pages. Run it against `next build` + `next start`: under `next dev` each first visit compiles the route (slow, flaky).
// `ADMIN_SHOTS=<dir>` also saves a screenshot of each page (desktop and phone projects) for a visual pass.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };
const SHOTS = process.env.ADMIN_SHOTS;
/** Calls that reach a courier or gateway: with live providers off (every e2e and demo run) the provider guard blocks them
 * and they answer 500 by design — the page shows the figure as unavailable. */
const PROVIDER_CALLS = ["/api/courier/steadfast/balance"];

/** Every listed page with a fixed address — the menu, its groups' tabs and the settings pages. Redirect-only routes and
 * full-screen tools (the Storefront Studio) are opened too: they must not break either. */
const PAGES = [...new Set(NAV_NODES.filter((n) => n.route && !isDynamicRoute(n.route) && n.kind !== "create").map((n) => n.route!.split("?")[0]!))].sort();

async function login(page: Page) {
  await page.goto("/admin/login", NAV);
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/, NAV);
}

test.describe("admin — every page opens", () => {
  test.describe.configure({ timeout: PAGES.length * 60_000 });

  test("every listed admin page draws without an error", async ({ page }, info) => {
    await login(page);
    const failures: string[] = [];
    for (const route of PAGES) {
      const serverErrors: string[] = [];
      const crashes: string[] = [];
      const onCrash = (error: Error) => crashes.push(error.message.split("\n")[0]!.slice(0, 160));
      page.on("pageerror", onCrash);
      const onResponse = (r: { status(): number; url(): string }) => {
        if (r.status() >= 500 && r.url().includes("/api/") && !PROVIDER_CALLS.includes(new URL(r.url()).pathname)) serverErrors.push(`${r.status()} ${new URL(r.url()).pathname}`);
      };
      page.on("response", onResponse);
      try {
        await page.goto(route, NAV);
        // Let the page's first queries land (or fail) before judging it.
        await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
        const broken = await page.getByTestId("admin-page-error").isVisible().catch(() => false);
        // A page draws its title once its first data arrives; give slow pages that long.
        const heading = await page.locator("h1:visible").first().waitFor({ state: "visible", timeout: 15_000 }).then(() => true, () => false);
        const notFound = await page.getByTestId("admin-not-found").isVisible().catch(() => false);
        const problems = [
          broken && "page error boundary",
          crashes.length > 0 && `browser error: ${crashes.join(" | ")}`,
          notFound && "not-found page",
          !heading && !route.startsWith("/admin/homepage") && "no page title",
          serverErrors.length > 0 && `server errors: ${serverErrors.join(", ")}`,
        ].filter(Boolean);
        if (problems.length) failures.push(`${route}: ${problems.join("; ")}`);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}${route.replace(/\//g, "_")}.png` });
      } catch (error) {
        failures.push(`${route}: ${(error as Error).message.split("\n")[0]}`);
      } finally {
        page.off("response", onResponse);
        page.off("pageerror", onCrash);
      }
    }
    expect(failures, `${failures.length} of ${PAGES.length} pages failed`).toEqual([]);
  });
});
