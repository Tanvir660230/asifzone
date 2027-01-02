import { ORDER_STATUS_NAMES, readStatusWords, type OrderStatus } from "@clothing-brand/shared";

/** The saved status names in words, for the settings history and All rules (docs/STATUS_NAMES.md). */
export function statusNamesInWords(value: unknown): string {
  const names = Object.entries(readStatusWords(value));
  return names.map(([status, name]) => `${ORDER_STATUS_NAMES[status as OrderStatus]}: ${name}`).join("; ") || "Built-in names";
}
