import type { OwedToYou } from "@/lib/api/finance-books";

/** What Money › Owed to you adds up. `total` is what should still come in; what the shop owes back to customers is kept
 * apart, so one customer's overpayment never hides another one's debt; an advance (`ahead`) is neither. */
export function summariseOwed(d: OwedToYou): { total: number; customers: number; ahead: number; back: number } {
  const sum = (rows: Array<{ amount: number }>) => rows.reduce((t, r) => t + r.amount, 0);
  const customers = sum(d.customers) + Math.max(0, d.withoutOrder);
  return { total: Math.max(0, d.courier) + Math.max(0, d.gateways) + Math.max(0, d.notBanked) + customers, customers, ahead: sum(d.paidAhead), back: sum(d.toCustomers) + Math.max(0, -d.withoutOrder) };
}

/** "since today", "1 day", "21 days": how long the money has been owed. */
export const owedFor = (days: number) => (days <= 0 ? "since today" : `for ${days} day${days === 1 ? "" : "s"}`);
