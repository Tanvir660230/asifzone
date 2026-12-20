/**
 * Display formatting driven by the store's configuration (docs/history/PHASE_7_AUDIT.md) — the ONE place that turns an amount or an
 * instant into text. Callers pass the store currency / timezone (API: domain/config/commerce-settings; web: StoreConfig).
 * Nothing here knows a particular currency or timezone.
 */

/** Number/date presentation locale. Locale is not a configurable concept yet (TARGET §7 `CommerceSettings.locale` is
 * future work), so it is declared once here instead of in every formatter. */
export const DISPLAY_LOCALE = "en-BD";

/** A currency formatter with the currency's narrow symbol ("৳", not "BDT"). Browsers from before 2020–21 (Chrome < 77,
 * Safari < 14.1 — still out there on old phones) throw a RangeError for `narrowSymbol`; they get the plain symbol
 * instead of a page that crashes on its first price. */
function currencyFormatter(currency: string, rest: Intl.NumberFormatOptions = {}): Intl.NumberFormat {
  try {
    return new Intl.NumberFormat(DISPLAY_LOCALE, { style: "currency", currency, currencyDisplay: "narrowSymbol", ...rest });
  } catch {
    return new Intl.NumberFormat(DISPLAY_LOCALE, { style: "currency", currency, currencyDisplay: "symbol", ...rest });
  }
}

/** "৳1,500" / "$1,500.25" / "৳179,120.50": the currency's own narrow symbol; whole amounts without decimals, any fraction
 * with both (never "৳179,120.5"). */
export function formatMoney(amountMajor: number, currency: string): string {
  const whole = Number.isInteger(Math.round(amountMajor * 100) / 100);
  return currencyFormatter(currency, { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format(amountMajor);
}

/** The currency's narrow symbol alone ("৳", "$") — for input labels such as "Amount (৳)". */
export function currencySymbol(currency: string): string {
  const part = currencyFormatter(currency)
    .formatToParts(0)
    .find((p) => p.type === "currency");
  return part?.value ?? currency;
}

/** "1 Oct 2026, 00:30" — an instant as wall-clock time in the store timezone. */
export function formatDateTime(instant: Date | string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, dateStyle: "medium", timeStyle: "short" }).format(new Date(instant));
}

/** "1 Oct 2026" — the store-timezone calendar date of an instant (its business date). */
export function formatDate(instant: Date | string, timeZone: string, options: Intl.DateTimeFormatOptions = { dateStyle: "medium" }): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, ...options }).format(new Date(instant));
}

/** "18:30" — the store-timezone clock time of an instant. */
export function formatTime(instant: Date | string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }).format(new Date(instant));
}
