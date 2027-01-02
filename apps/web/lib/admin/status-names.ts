import { ORDER_STATUS_NAMES, readStatusWords, type OrderStatus } from "@clothing-brand/shared";

/** The saved status names in words, for the settings history and All rules (docs/STATUS_NAMES.md). */
export function statusNamesInWords(value: unknown, t: (phrase: string) => string = (p) => p): string {
  const names = Object.entries(readStatusWords(value));
  return names.map(([status, name]) => `${t(ORDER_STATUS_NAMES[status as OrderStatus])}: ${name}`).join("; ") || t("Built-in names");
}
