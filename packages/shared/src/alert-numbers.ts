import { z } from "zod";

/**
 * When the store warns staff (Settings › Orders & delivery › Warnings, docs/ALERT_NUMBERS.md). Each number only decides when
 * something is pointed out: none of them changes an order, stock or the books. `fallback` is what was fixed in code before.
 */
export const ALERT_NUMBERS = {
  codPendingHours: { fallback: 48, min: 12, max: 336, unit: "hours", label: "Cash on delivery order still not confirmed", hint: "Dashboard › To do." },
  duplicateOrderHours: { fallback: 48, min: 1, max: 336, unit: "hours", label: "Two orders from one phone look like a duplicate", hint: "Placed within this many hours of each other." },
  courierUnpaidDays: { fallback: 7, min: 1, max: 60, unit: "days", label: "Delivered, but the courier hasn't paid", hint: "Money & books alerts." },
  exchangeItemBackDays: { fallback: 5, min: 1, max: 30, unit: "days", label: "Old item not back after an exchange", hint: "A notice says to ask the courier for it." },
  reorderWithinDays: { fallback: 3, min: 0, max: 30, unit: "days", label: "Show what to reorder early by", hint: "Before the last day to order. Stock › Today." },
  runOutDays: { fallback: 7, min: 1, max: 60, unit: "days", label: "Stock will run out within", hint: "The daily brief and Products to act on." },
} as const;

export type AlertNumberKey = keyof typeof ALERT_NUMBERS;
export type AlertNumbers = Record<AlertNumberKey, number>;
export const ALERT_NUMBER_KEYS = Object.keys(ALERT_NUMBERS) as AlertNumberKey[];

const rule = (key: AlertNumberKey) => {
  const { min, max, unit } = ALERT_NUMBERS[key];
  return z.coerce.number().int("Use a whole number").min(min, `At least ${min} ${unit}`).max(max, `At most ${max} ${unit}`).optional();
};
export const alertNumberFields = {
  codPendingHours: rule("codPendingHours"),
  duplicateOrderHours: rule("duplicateOrderHours"),
  courierUnpaidDays: rule("courierUnpaidDays"),
  exchangeItemBackDays: rule("exchangeItemBackDays"),
  reorderWithinDays: rule("reorderWithinDays"),
  runOutDays: rule("runOutDays"),
};

/** The store's numbers, each falling back to the built-in one (settings cached before a number existed don't have it). */
export function readAlertNumbers(settings: Partial<Record<AlertNumberKey, number | null>> | null | undefined): AlertNumbers {
  return Object.fromEntries(ALERT_NUMBER_KEYS.map((k) => [k, settings?.[k] ?? ALERT_NUMBERS[k].fallback])) as AlertNumbers;
}
