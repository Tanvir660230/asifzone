/**
 * The bill's own unit count, typed from the paper: the items must add up to it, so a size in the wrong box or a missing size
 * is caught before stock changes. With a single number to enter there is nothing to add up, so by default it is only asked
 * when a purchase has more than one. The store chooses (Settings › Orders & delivery › Buying).
 */
export const BILL_UNITS_CHECKS = ["SEVERAL", "ALWAYS", "OFF"] as const;
export type BillUnitsCheck = (typeof BILL_UNITS_CHECKS)[number];

export const readBillUnitsCheck = (v: unknown): BillUnitsCheck => BILL_UNITS_CHECKS.find((c) => c === v) ?? "SEVERAL";

/** `items`: how many separate quantities were entered (each size counts). */
export const billUnitsNeeded = (rule: BillUnitsCheck, items: number): boolean => rule === "ALWAYS" || (rule === "SEVERAL" && items > 1);
