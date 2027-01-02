import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { PERMISSIONS } from "@clothing-brand/shared";
import { listRoutes, routePermission } from "../../test-routes";
import { requirePermission } from "../../middlewares/require-admin";
import { AppError } from "../../lib/app-error";

// Phase 10 (docs/history/PHASE_10_AUDIT.md) architecture guards: one authorization model, enforced on the server, stated per route.

const API = join(__dirname, "..", "..");
const WEB = join(API, "..", "..", "web");
const SHARED = join(API, "..", "..", "..", "packages", "shared", "src");
const code = (file: string) =>
  readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => !/^\s*(\/\/|\*|\/\*\*|\/\*)/.test(l))
    .join("\n");
function files(dir: string, ext: RegExp, skip = /node_modules|\.next|dist|e2e/): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (skip.test(p)) return [];
    return statSync(p).isDirectory() ? files(p, ext, skip) : ext.test(name) ? [p] : [];
  });
}
const apiSource = files(API, /\.ts$/).filter((f) => !/\.test\.ts$|test-(fixtures|routes|guard|setup)\.ts$/.test(f));
// Same rule as apiSource: tests may read the shared role map to simulate a role (the web's architecture tests render the
// OWNER and STAFF sidebars from it); production web code may not.
const webSource = files(WEB, /\.(ts|tsx)$/).filter((f) => !/\.test\.tsx?$/.test(f));

/** The audited public surface (docs/history/PHASE_10_AUDIT.md §B): storefront reads, auth bootstrap, checkout / quote, guest
 * tracking (order number + phone), beacons, provider callbacks. A new unauthenticated route is a deliberate decision. */
const PUBLIC_ROUTES = [
  "GET /health",
  "GET /health/ready",
  "GET /api/pay/:token", // payment link (docs/ORDER_ADJUSTMENTS.md §11): the 256-bit token is the capability; rate-limited
  "GET /api/review-link/:code", // the customer's review link from the SMS two days after delivery: the HMAC-signed code is the key; rate-limited
  "POST /api/review-link/:code", // a review of a product in that delivered order only (modules/reviews/review-request.ts)
  "GET /api/order-confirm/:code", // the customer confirms their own order from the SMS link: the HMAC-signed code is the key; rate-limited
  "POST /api/order-confirm/:code", // confirm or cancel a PENDING cash-on-delivery order only (modules/orders/self-confirm.ts)
  "POST /api/ipcall/voice-hook/:token", // IP Call BD's report on an automatic confirmation call: the HMAC-signed token is the key; press 1 confirms a PENDING COD order only (modules/phone-calls/auto-confirm-call.service.ts)
  "POST /api/checkout-leads/capture", // incomplete orders: what a shopper typed at checkout, rate-limited; saves a lead, changes nothing else (docs/INCOMPLETE_ORDERS.md)
  "GET /api/checkout-leads/resume/:code", // the resume link staff send: the HMAC-signed code is the key; returns that lead's bag and details only
  "POST /api/pay/:token/start", // Phase 11: readiness — booleans only (postgres / redis / outbox dispatcher)
  "GET /api/v1/ops/attention", // Phase 11: counts only; gated by requireOpsReadOrMonitorToken (ops.read or the monitor token)
  "POST /api/auth/login",
  "POST /api/auth/google",
  "POST /api/auth/login/2fa", // the 2-step code after the password: needs the short-lived challenge from it (admin audit phase 2)
  "POST /api/auth/logout",
  "POST /api/auth/refresh",
  "POST /api/auth/admin-invites/accept",
  "GET /api/categories/tree",
  "GET /api/categories/slug/:slug",
  "GET /api/categories/slug/:slug/stock",
  "GET /api/attributes/",
  "GET /api/attributes/:id",
  "GET /api/products/storefront",
  "GET /api/products/storefront/facets",
  "GET /api/products/storefront/by-ids",
  "GET /api/products/storefront/trending",
  "GET /api/products/storefront/recommended",
  "GET /api/products/storefront/suggest",
  "GET /api/products/storefront/popular-searches",
  "GET /api/products/slug/:slug",
  "GET /api/products/:id/similar",
  "GET /api/products/:id/rail/:key",
  "GET /api/products/:id/frequently-bought-together",
  "GET /api/products/:id/complete-your-look",
  "GET /api/products/:id/budget-alternatives",
  "GET /api/products/:id/upgrade-options",
  "GET /api/products/:id/premium-alternatives",
  "GET /api/products/:id/urgency-signals",
  "POST /api/products/:id/view",
  "POST /api/orders/",
  "POST /api/orders/track",
  "POST /api/orders/:orderNumber/retry-payment",
  "POST /api/return-requests/guest/options", // order number + the phone on the order, as tracking; rate limited
  "POST /api/return-requests/guest",
  "POST /api/coupons/validate",
  "POST /api/coupons/best",
  "GET /api/coupons/active",
  "GET /api/bundles/for-product/:productId",
  "POST /api/bundles/preview",
  "GET /api/reviews/",
  "GET /api/reviews/featured",
  "GET /api/redirects/active",
  "POST /api/payments/sslcommerz/success",
  "POST /api/payments/sslcommerz/fail",
  "POST /api/payments/sslcommerz/cancel",
  "POST /api/payments/sslcommerz/ipn",
  "GET /api/payments/eps/success",
  "GET /api/payments/eps/fail",
  "GET /api/payments/eps/cancel",
  "GET /api/payment-methods/active",
  "GET /api/flash-sales/active",
  "GET /api/banners/active",
  "GET /api/homepage-sections/active",
  "GET /api/landing-pages/public/:slug", // a published campaign landing page only (docs/VARIANT_GROUPS_AND_LANDING_PAGES.md §2)
  "GET /api/product-families/for/:productId", // a product page's families: members on sale only, no cost or stock count (§3)
  "GET /api/social-links/active",
  "POST /api/newsletter/subscribe",
  "POST /api/feedback/",
  "POST /api/customers/register",
  "POST /api/customers/login",
  "POST /api/customers/logout",
  "POST /api/customers/refresh",
  "POST /api/customers/forgot-password",
  "POST /api/customers/reset-password",
  "POST /api/customers/verify-email",
  "POST /api/customers/claim/confirm", // Phase 11 (BD-11.6 a): the emailed link that proves an existing record's email
  "POST /api/customers/unsubscribe",
  "POST /api/customers/google",
  "POST /api/customers/otp/request",
  "POST /api/customers/otp/verify",
  "POST /api/analytics/pageview",
  "POST /api/analytics/pageview/:id/exit",
  "POST /api/analytics/funnel-event",
  "POST /api/analytics/search-session",
  "POST /api/analytics/meta-event", // Meta Pixel server copy: forwards one validated event to the Conversions API, stores nothing; own rate limit
  "GET /api/settings/",
  "POST /api/courier/steadfast/webhook",
  "GET /api/v1/webhooks/meta/", // Social Inbox: Meta's subscription handshake (verify token)
  "POST /api/v1/webhooks/meta/", // Social Inbox: Meta's message webhook, trusted only through its HMAC signature
  "POST /api/v1/checkout/quote",
  "POST /api/v1/checkout/quote/best-coupon",
  "POST /api/v1/client-errors/", // Site health: browser crash beacon, rate-limited
  "POST /api/v1/vitals/", // Site health: real-visitor speed beacon, rate-limited

];

/** Self-service admin routes: own session and own notifications — no permission, by design. */
const SELF_SERVICE = ["GET /api/auth/me", "GET /api/auth/sessions", "DELETE /api/auth/sessions/:id", "POST /api/auth/sessions/revoke-others", "POST /api/auth/logout-all", "POST /api/auth/2fa/setup", "POST /api/auth/2fa/enable", "POST /api/auth/2fa/disable", "GET /api/notifications/", "POST /api/notifications/:id/read", "POST /api/notifications/read-all", "GET /api/v1/admin/attention", "GET /api/v1/admin/views", "POST /api/v1/admin/views", "PATCH /api/v1/admin/views/:id", "GET /api/v1/admin/home-layout", "PUT /api/v1/admin/home-layout", "PUT /api/v1/admin/language", "DELETE /api/v1/admin/views/:id", "GET /api/v1/admin/list-preferences/:list", "PUT /api/v1/admin/list-preferences/:list", "GET /api/v1/admin/print-preferences/:surface", "PUT /api/v1/admin/print-preferences/:surface", "POST /api/v1/admin/print-preferences/:surface/used","GET /api/v1/admin/store-capabilities", "GET /api/own-tags/", "GET /api/own-fields/", "POST /api/admin-usage/views", "GET /api/tasks/", "GET /api/tasks/due-count", "GET /api/tasks/people", "POST /api/tasks/", "PATCH /api/tasks/:id", "POST /api/tasks/:id/done", "POST /api/tasks/:id/reopen", "DELETE /api/tasks/:id"]; // own-tags, own-fields: the lists of names only, used on orders and customers // admin-usage: counts only the caller's own page opens // tasks: My work — the service decides whose // attention: each section re-checks the caller's permissions; views: the caller's own (DR-18)

describe("requirePermission on its own (defence in depth, independent of route order)", () => {
  const run = (admin: unknown) => {
    let result: unknown = "not called";
    requirePermission("orders.delete")({ admin } as never, {} as never, (err?: unknown) => (result = err ?? "next"));
    return result;
  };
  it("no identity → 401, missing permission → 403, holding it → next()", () => {
    expect(run(undefined)).toMatchObject({ statusCode: 401 });
    expect(run({ adminId: "a", role: "STAFF", permissions: ["orders.read"] })).toMatchObject({ statusCode: 403, message: "Forbidden" });
    expect(run({ adminId: "a", role: "OWNER", permissions: ["orders.delete"] })).toBe("next");
    expect(run(undefined)).toBeInstanceOf(AppError);
  });
});

describe("authorization — architecture guards", () => {
  const routes = listRoutes();
  const admin = routes.filter((r) => routePermission(r) !== null);

  it("every admin route states exactly one decision — a known permission, after authentication — or is a named self-service route", () => {
    const problems: string[] = [];
    for (const r of admin) {
      const key = `${r.method} ${r.path}`;
      const decisions = r.chain.filter((n) => n.startsWith("requirePermission(") || n === "requireSelf");
      if (decisions.length !== 1) problems.push(`${key}: ${decisions.length} decisions`);
      const perm = routePermission(r)!;
      if (perm === "(self)") {
        if (!SELF_SERVICE.includes(key)) problems.push(`${key}: self-service not in the allowlist`);
      } else if (!perm.split(",").every((p) => (PERMISSIONS as readonly string[]).includes(p))) problems.push(`${key}: unknown permission ${perm}`);
      if (r.chain.indexOf("requireAdmin") > r.chain.findIndex((n) => n.startsWith("requirePermission(") || n === "requireSelf")) problems.push(`${key}: decision before authentication`);
    }
    expect(problems).toEqual([]);
    expect(admin.filter((r) => routePermission(r) === "(self)").map((r) => `${r.method} ${r.path}`).sort()).toEqual([...SELF_SERVICE].sort());
  });

  it("no route is public unless it is on the audited public list (an alternate route can't bypass authorization)", () => {
    const publicNow = routes.filter((r) => !r.chain.includes("requireAdmin") && !r.chain.includes("requireCustomer")).map((r) => `${r.method} ${r.path}`);
    expect(publicNow.sort()).toEqual([...PUBLIC_ROUTES].sort());
  });

  it("no permission middleware sits on a route without authentication (it would never see an admin)", () => {
    const orphans = routes.filter((r) => !r.chain.includes("requireAdmin") && r.chain.some((n) => n.startsWith("requirePermission(") || n === "requireSelf"));
    expect(orphans.map((r) => `${r.method} ${r.path}`)).toEqual([]);
  });

  it("ops, outbox, repair, user-management and audit routes are never public or customer routes", () => {
    const sensitive = routes.filter((r) => /^\/api\/(v1\/(ops|outbox|metrics\/consistency|storefront\/read-model)|payment-admin|auth\/admin|audit-logs|sms-settings)/.test(r.path) && r.path !== "/api/auth/admin-invites/accept");
    expect(sensitive.length).toBeGreaterThan(15);
    for (const r of sensitive) {
      if (r.path === "/api/v1/ops/attention") {
        // Phase 11: the one ops route an external monitor may call — still gated (ops.read session or monitor token).
        expect(r.chain).toContain("requireOpsReadOrMonitorToken");
        continue;
      }
      expect(routePermission(r), `${r.method} ${r.path}`).toMatch(/^(ops\.|users\.manage|audit\.read|settings\.manage|payments\.read)/);
    }
  });

  it("role logic lives in one place: no requireRole, no role-string comparisons outside the auth module", () => {
    const offenders = apiSource
      .filter((f) => !/domain[\\/]auth[\\/]|modules[\\/]auth[\\/]auth\.service\.ts$/.test(f))
      .filter((f) => /\brequireRole\b|\.role\s*[!=]==\s*"(OWNER|STAFF)"|role\s*[!=]==\s*"(OWNER|STAFF)"/.test(code(f)))
      .map((f) => relative(API, f));
    expect(offenders).toEqual([]);
  });

  it("the permission vocabulary and role map are defined once (packages/shared) — the web never re-derives them", () => {
    expect(code(join(SHARED, "permissions.ts"))).toMatch(/export const ROLE_PERMISSIONS/);
    const redefined = [...apiSource, ...webSource].filter((f) => /ROLE_PERMISSIONS\s*[:=]|OWNER_ONLY_PERMISSIONS\s*=|const PERMISSIONS\s*=/.test(code(f)));
    expect(redefined.map((f) => relative(API, f))).toEqual([]);
    const webDerives = webSource.filter((f) => /\b(ROLE_PERMISSIONS|permissionsForRole|roleHasPermission|OWNER_ONLY_PERMISSIONS)\b/.test(code(f)));
    expect(webDerives.map((f) => relative(WEB, f))).toEqual([]);
  });

  it("the web decides visibility from the permissions the API returns, never by comparing role strings", () => {
    // Allowed: showing the role as a label (the shell header, the team list).
    const DISPLAY_ONLY = /app[\\/]admin[\\/]\(shell\)[\\/](layout\.tsx|team[\\/]page\.tsx)$/;
    const offenders = webSource.filter((f) => !DISPLAY_ONLY.test(f)).filter((f) => /role\s*[!=]==\s*"(OWNER|STAFF)"/.test(code(f)));
    expect(offenders.map((f) => relative(WEB, f))).toEqual([]);
    expect(code(join(WEB, "lib", "auth.ts"))).toMatch(/export function adminCan\(/);
  });

  it("authentication re-reads the admin from the database; tokens carry a type", () => {
    expect(code(join(API, "middlewares", "require-admin.ts"))).toMatch(/resolveAdminIdentity\(/);
    expect(code(join(API, "domain", "auth", "authorization.ts"))).toMatch(/prisma\.adminUser\.findUnique\(/);
    expect(code(join(API, "domain", "auth", "authorization.ts"))).toMatch(/!admin\.isActive/);
    expect(code(join(API, "lib", "jwt.ts"))).toMatch(/payload\.typ !== ADMIN_TOKEN_TYPE/);
    expect(code(join(API, "lib", "customer-jwt.ts"))).toMatch(/payload\.typ !== CUSTOMER_TOKEN_TYPE/);
  });

  it("every customer-facing order response goes through the customer view", () => {
    const orderCtl = code(join(API, "modules", "orders", "order.controller.ts"));
    expect(orderCtl).toMatch(/json\(\{ order: toCustomerOrder\(order\) \}\)/); // checkout
    expect(orderCtl).toMatch(/order: toCustomerOrder\(await orderService\.trackOrder\(/); // guest tracking
    const customerCtl = code(join(API, "modules", "customers", "customer.controller.ts"));
    expect(customerCtl).toMatch(/items: result\.items\.map\(toCustomerOrder\)/);
    expect(customerCtl).toMatch(/order: toCustomerOrder\(order\)/);
    const returnsCtl = code(join(API, "modules", "return-requests", "return-request.controller.ts"));
    expect(returnsCtl).toMatch(/items: result\.items\.map\(toCustomerReturnRequest\)/);
    expect(returnsCtl).toMatch(/request: toCustomerReturnRequest\(request\)/);
    // The view is a whitelist, and it never names cost or staff-only fields.
    const view = code(join(API, "modules", "orders", "customer-order-view.ts"));
    for (const f of ["adminNotes", "unitCostSnapshot", "changedByAdmin", "idempotencyKey", "callAttempts", "categoryIdSnapshot"]) expect(view).not.toContain(`"${f}"`);
  });

  it("admin-account changes go through the owner-protected service, never a direct write elsewhere", () => {
    const writers = apiSource
      .filter((f) => /adminUser\.(update|updateMany|delete|deleteMany|create|upsert)\(/.test(code(f)))
      .map((f) => relative(API, f).replace(/\\/g, "/"));
    // two-step.service.ts writes only an admin's own 2-step sign-in columns (admin audit phase 2) — never role or active.
    // list-preferences.service.ts writes only the admin's own list display preferences (Order Operations phase 2).
    // print-preferences.service.ts writes only the admin's own print settings (print & packing programme phase 1).
    // home-layout.service.ts writes only the admin's own arrangement of Home (docs/HOME_LAYOUT.md).
    // admin-language.service.ts writes only the language of the admin's own console (docs/ADMIN_LANGUAGE.md).
    expect(writers.sort()).toEqual(["modules/admin-home/admin-language.service.ts", "modules/admin-home/home-layout.service.ts", "modules/admin-home/list-preferences.service.ts", "modules/admin-home/print-preferences.service.ts", "modules/auth/auth.service.ts", "modules/auth/two-step.service.ts"]);
    expect(code(join(API, "modules", "auth", "auth.service.ts"))).toMatch(/assertKeepsAnActiveOwner\(tx, adminId/);
    const twoStep = code(join(API, "modules", "auth", "two-step.service.ts"));
    expect(twoStep).not.toMatch(/\b(role|isActive|passwordHash|email)\s*:/);
    const listPrefs = code(join(API, "modules", "admin-home", "list-preferences.service.ts"));
    expect(listPrefs).not.toMatch(/\b(role|isActive|passwordHash|email|totp\w*)\s*:/);
    expect(listPrefs).toMatch(/data: \{ listPreferences:/);
    const printPrefs = code(join(API, "modules", "admin-home", "print-preferences.service.ts"));
    expect(printPrefs).not.toMatch(/\b(role|isActive|passwordHash|email|totp\w*)\s*:/);
    expect(printPrefs).toMatch(/data: \{ printPreferences:/);
    const homeLayout = code(join(API, "modules", "admin-home", "home-layout.service.ts"));
    expect(homeLayout).not.toMatch(/\b(role|isActive|passwordHash|email|totp\w*)\s*:/);
    expect(homeLayout).toMatch(/data: \{ homeLayout:/);
    const language = code(join(API, "modules", "admin-home", "admin-language.service.ts"));
    expect(language).not.toMatch(/\b(role|isActive|passwordHash|email|totp\w*)\s*:/);
    expect(language).toMatch(/data: \{ language:/);
  });
});
