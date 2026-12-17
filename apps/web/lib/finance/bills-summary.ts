/** What Bills to pay adds up: the whole amount owed, and the part of it already late. */
export type BillAmount = { amount: number; late?: boolean; overdue?: number };

/**
 * `overdue` is the part of a bill's `amount` that is already late — a supplier's balance is often only partly overdue.
 * Without it, a `late` bill counts in full and any other bill not at all. Late never exceeds the amount owed.
 */
export function summariseBills(bills: BillAmount[]): { total: number; late: number } {
  let total = 0;
  let late = 0;
  for (const b of bills) {
    total += b.amount;
    late += Math.min(b.amount, Math.max(0, b.overdue ?? (b.late ? b.amount : 0)));
  }
  return { total, late };
}
