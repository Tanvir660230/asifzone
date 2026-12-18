import { storeCurrencySymbol } from "@/lib/format";
import { DISPLAY_LOCALE } from "@clothing-brand/shared";

/** A cost per stock unit (e.g. ৳0.0125 per cm) — up to 4 decimals, since material units are small. */
export function formatUnitCost(value: number, unit: string | null): string {
  return `${storeCurrencySymbol()}${value.toLocaleString(DISPLAY_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 4 })} / ${unit ?? "unit"}`;
}
