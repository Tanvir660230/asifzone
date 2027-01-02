import { DISPLAY_LOCALE, currencySymbol, formatDate as formatZonedDate, formatDateTime, formatMoney, formatTime } from "@clothing-brand/shared";
import { getStoreConfig } from "./store-config";
import { ownStatusName, statusOf, TONE_BADGE_VARIANT, TONE_PILL_CLASS, TONE_TEXT_CLASS } from "./status";

/** A store amount in the store currency ("৳1,500" for BDT, "$1,500.25" for USD). `currency` overrides it for an amount that
 * carries its own (e.g. a product's server-resolved `pricing.currency` in a server component). */
/** How a payment provider reads to staff — the order's payments card and Finance › Transactions. */
export const PAYMENT_PROVIDER_LABEL: Record<"SSLCOMMERZ" | "EPS_PG" | "COD" | "MANUAL" | "STORE_CREDIT", string> = {
  SSLCOMMERZ: "SSLCommerz",
  EPS_PG: "EPS",
  COD: "Cash on delivery (courier)",
  MANUAL: "Recorded by staff",
  STORE_CREDIT: "Store balance",
};

export function formatPrice(value: string | number, currency?: string): string {
  const amount = typeof value === "string" ? Number(value) : value;
  return formatMoney(amount, currency ?? getStoreConfig().currency);
}

/** An amount rounded to the whole unit — for summary tiles and headline figures, where paisa is noise ("৳664,194", not
 * "৳664,193.91"). Tables and documents keep formatPrice's exact amount. */
export function formatPriceWhole(value: string | number, currency?: string): string {
  const amount = typeof value === "string" ? Number(value) : value;
  return formatPrice(Math.round(amount), currency);
}

/** The store currency's symbol alone ("৳", "$") — for labels such as "Amount (৳)" and chart axes. */
export function storeCurrencySymbol(): string {
  return currencySymbol(getStoreConfig().currency);
}

/** The store currency code ("BDT") — for labels such as "Base price (BDT)". */
export function storeCurrencyCode(): string {
  return getStoreConfig().currency;
}

/** "1,204" for a plain count, no currency symbol — for KPI tiles (visitors, orders) that would
 * otherwise misleadingly borrow formatPrice's currency sign. */
export function formatCount(value: number): string {
  return value.toLocaleString(DISPLAY_LOCALE);
}

/** An instant's calendar date in the STORE timezone ("30 Sept 2026") — the same business day reports put it in, whatever the
 * viewer's own timezone (Phase 7). */
export function formatStoreDate(iso: string | Date, options?: Intl.DateTimeFormatOptions): string {
  return formatZonedDate(iso, getStoreConfig().timezone, options);
}

/** An instant as store-timezone wall-clock time ("30 Sept 2026, 18:30"). */
export function formatStoreDateTime(iso: string | Date): string {
  return formatDateTime(iso, getStoreConfig().timezone);
}

/** An instant's store-timezone clock time ("18:30"). */
export function formatStoreTime(iso: string | Date): string {
  return formatTime(iso, getStoreConfig().timezone);
}

/** "3h ago" / "12m ago" / "just now" — shared by the notification bell and the BI activity feed so
 * an alert's age reads identically wherever it's shown. */
export function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/** "John Doe" -> "JD" — first + last initial, for avatar-chip placeholders (orders list/detail,
 * anywhere a customer name needs a compact visual anchor without a real photo). */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")).toUpperCase();
}

/** Plain-text fallback for contexts (meta tags, JSON-LD, previews) that can't render the rich-text
 * HTML a product description is actually stored as — strips tags rather than displaying them raw. */
export function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

/** Percent change vs. a prior-period baseline, for trend indicators. Null when there's no baseline to compare against. */
export function computeTrendPct(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? null : 100;
  return ((current - previous) / previous) * 100;
}

/** Milliseconds -> "2m 15s" / "45s" — for session-duration and time-per-page BI metrics. */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.round(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) return `${seconds}s`;
  return `${minutes}m ${seconds}s`;
}

/** "3 hours ago" / "2 days ago" style relative time, for urgency signals like "Last purchased…". */
/** "August 20, 2026" style, for a real admin-set restock date. */
export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}

/** A server business date ("2026-09-30", already in the store timezone — docs/METRICS_REGISTRY.md §1) as "30 Sept", day
 * before month like every other date in the console (formatStoreDateTime, formatBookDate).
 * Formatted as a calendar date, never converted through the viewer's timezone (which could shift it a day). */
export function formatBusinessDate(date: string, options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }): string {
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m) return date;
  return new Date(Date.UTC(y, m - 1, d || 1)).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });
}

/** "partly received" → "Partly received": a lower-case label (written to sit inside sentences) shown on its own, as in a Badge. */
export function upperFirst(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

/** A server code shown to a person: "PARTIAL_RETURN" → "Partial return". For values with no entry in the status
 * registry (lib/status.ts) — a code is never printed raw. */
export function codeLabel(code: string): string {
  return upperFirst(code.toLowerCase().replace(/_/g, " "));
}

/** A books date ("2026-10-01" — a financial / business date, or an ISO instant's date part) as "1 Oct 2026", the same
 * day-month-year style as formatStoreDateTime. Never shifted through a timezone. No date → "—". */
export function formatBookDate(date: string | null | undefined): string {
  if (!date) return "—";
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  if (!y || !m) return date;
  return new Date(Date.UTC(y, m - 1, d || 1)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** A marketing campaign's channel as a person reads it. */
export const CAMPAIGN_CHANNEL_LABEL: Record<string, string> = { SMS: "SMS", EMAIL: "Email", PUSH: "App notification" };

/** "1 order", "3 orders" — never "order(s)". The word takes a plain -s. */
export function countLabel(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** A span of month keys from the server ("2026-09 to 2026-11") as words: "Sept – Nov 2026". Anything else is returned as is. */
export function formatMonthSpan(span: string): string {
  const m = /^(\d{4})-(\d{2}) to (\d{4})-(\d{2})$/.exec(span.trim());
  if (!m) return span;
  const month = (y: string, mo: string, year: boolean) =>
    new Date(Date.UTC(Number(y), Number(mo) - 1, 1)).toLocaleDateString("en-GB", { month: "short", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });
  const [y1, m1, y2, m2] = m.slice(1) as [string, string, string, string];
  if (y1 === y2 && m1 === m2) return month(y2, m2, true);
  return `${month(y1, m1, y1 !== y2)} – ${month(y2, m2, true)}`;
}

/** "Aug 20" style — for a delivery-date estimate range, where the year is implied and two of
 * these get shown side by side ("Aug 6 – Aug 7"). */
export function formatDateShort(date: Date): string {
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Moderation-style status (return requests, reviews) → shared Badge variant. One mapping for every
 * PENDING / APPROVED / REJECTED workflow — the status registry (lib/status.ts). */
export function approvalStatusBadgeVariant(status: "PENDING" | "APPROVED" | "REJECTED"): "warning" | "success" | "danger" {
  return TONE_BADGE_VARIANT[statusOf("approval", status).tone] as "warning" | "success" | "danger";
}

// Order status words and colour — views over the status registry (lib/status.ts), the one source of truth for every
// screen that shows an order's status (admin orders list/detail, account orders list/detail).
export function orderStatusBadgeClass(status: string): string {
  return TONE_PILL_CLASS[statusOf("order", status).tone];
}

/** What the console calls an order status: the store's own name for it, or the built-in one. */
export function orderStatusLabel(status: string): string {
  return ownStatusName(status) ?? statusOf("order", status).label;
}

/** What a customer reads for it: always the built-in words, never a name staff gave it for themselves. */
export function customerOrderStatusLabel(status: string): string {
  return statusOf("order", status).label;
}

/** Short label for fixed-size status pills (admin orders list), where the full label would wrap. */
export function orderStatusShortLabel(status: string): string {
  const entry = statusOf("order", status);
  return ownStatusName(status) ?? entry.short ?? entry.label;
}

/** A Steadfast `delivery_status` — colour, plain-language label and explanation — from the status registry
 * (lib/status.ts), so a given courier status reads the same on every screen. */
export function courierStatusBadgeClass(status: string): string {
  return TONE_PILL_CLASS[statusOf("courier", status).tone];
}

export function courierStatusLabel(status: string): string {
  return statusOf("courier", status).label;
}

/** Longer explanation of what a courier status means — the badge's hover title. */
export function courierStatusDescription(status: string): string {
  return statusOf("courier", status).meaning ?? "Status reported by Steadfast.";
}

// Payment status (a projection of the server's payment ledger, docs/PAYMENT_LEDGER.md) → label and colour, from the
// status registry (lib/status.ts). Before Phase 4 three inline ternaries showed anything that wasn't PAID/FAILED as
// "Unpaid", so a refunded order read as unpaid.
export function paymentStatusLabel(status: string): string {
  return statusOf("payment", status).label;
}

export function paymentStatusTextClass(status: string): string {
  return TONE_TEXT_CLASS[statusOf("payment", status).tone];
}
