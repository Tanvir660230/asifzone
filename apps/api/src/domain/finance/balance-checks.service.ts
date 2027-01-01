/**
 * Match the money (docs/FINANCE_ALERTS.md §2): at month-end a person types what the bank or bKash shows, and the books say
 * whether they agree. Nothing is posted: a difference means something was not entered (or entered twice), and it is fixed
 * where it belongs. The comparison is made again from the books every time it is read, so a later correction clears a
 * difference and a later mistake brings it back.
 */
import { prisma } from "../../config/prisma";
import { recordFinanceAudit, type FinanceActor } from "./finance-audit";
import { businessToday, getFinanceContext, type FinanceBusinessInfo } from "./finance-context";
import { financeTransaction } from "./finance-tx";
import { businessDateOf, dateColumn, financeError, toDecimal, toMajorNumber, toMinor } from "./finance-values";
import { moneyBalanceAt } from "./ledger.service";

const KINDS = ["BANK", "MOBILE_WALLET"] as const;

export interface MoneyMatch {
  account: { id: string; name: string; kind: string };
  status: "TODO" | "MATCHED" | "DIFFERS";
  /** The last balance typed for the end of the month or later. */
  check: { asOf: string; stated: number; books: number; /** stated − books */ difference: number; note: string | null; createdAt: Date } | null;
}

/** Every bank and wallet account that moved by the month's last day, with the latest balance typed for that day or after
 * it (a balance that agrees later covers the days before it, as a completed reconciliation does). */
export async function moneyMatches(business: FinanceBusinessInfo, monthEnd: string): Promise<MoneyMatch[]> {
  const cur = business.baseCurrency;
  const accounts = await prisma.financialAccount.findMany({
    where: { businessId: business.id, isActive: true, kind: { in: [...KINDS] }, ledgerAccount: { lines: { some: { entry: { status: "POSTED", entryDate: { lte: dateColumn(monthEnd) } } } } } },
    select: { id: true, name: true, kind: true, ledgerAccountId: true, balanceChecks: { where: { asOf: { gte: dateColumn(monthEnd) } }, orderBy: { createdAt: "desc" }, take: 1 } },
    orderBy: [{ kind: "asc" }, { name: "asc" }],
  });
  return Promise.all(accounts.map(async (a) => {
    const account = { id: a.id, name: a.name, kind: a.kind };
    const c = a.balanceChecks[0];
    if (!c) return { account, status: "TODO" as const, check: null };
    const asOf = businessDateOf(c.asOf);
    const books = await moneyBalanceAt(prisma, business.id, a.ledgerAccountId, cur, asOf);
    const stated = toMinor(c.stated, cur);
    return {
      account, status: stated === books ? ("MATCHED" as const) : ("DIFFERS" as const),
      check: { asOf, stated: toMajorNumber(stated, cur), books: toMajorNumber(books, cur), difference: toMajorNumber(stated - books, cur), note: c.note, createdAt: c.createdAt },
    };
  }));
}

/** What the courier still holds by the books on a day — shown beside the match, never a step (its parcels are checked on
 * the Steadfast check). Null when the store has no courier account. */
export async function heldByCourier(business: FinanceBusinessInfo, date: string): Promise<number | null> {
  const accounts = await prisma.financialAccount.findMany({ where: { businessId: business.id, isActive: true, kind: "COURIER" }, select: { ledgerAccountId: true } });
  if (!accounts.length) return null;
  const held = await Promise.all(accounts.map((a) => moneyBalanceAt(prisma, business.id, a.ledgerAccountId, business.baseCurrency, date)));
  return toMajorNumber(held.reduce((s, v) => s + v, 0), business.baseCurrency);
}

export async function recordBalanceCheck(input: { financialAccountId: string; asOf: string; stated: number; note?: string | null }, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  const cur = business.baseCurrency;
  if (input.asOf > businessToday(business)) throw financeError(400, "CHECK_IN_FUTURE", "Use a day up to today");
  if (business.openingDate && input.asOf < business.openingDate) throw financeError(400, "BEFORE_OPENING_DATE", `The books start on ${business.openingDate}`);
  return financeTransaction(async (tx) => {
    const fa = await tx.financialAccount.findFirst({ where: { id: input.financialAccountId, businessId: business.id } });
    if (!fa) throw financeError(404, "FINANCIAL_ACCOUNT_NOT_FOUND", "Financial account not found");
    if (!(KINDS as readonly string[]).includes(fa.kind)) throw financeError(400, "BALANCE_CHECK_KIND", "Only a bank or wallet account is matched here — cash is counted under My cash");
    const books = await moneyBalanceAt(tx, business.id, fa.ledgerAccountId, cur, input.asOf);
    const stated = Math.sign(input.stated) * toMinor(Math.abs(input.stated), cur);
    const row = await tx.balanceCheck.create({
      data: { businessId: business.id, financialAccountId: fa.id, asOf: dateColumn(input.asOf), stated: toDecimal(stated, cur), expected: toDecimal(books, cur), note: input.note?.trim() || null, checkedByAdminId: actor.type === "ADMIN" ? actor.adminId : null },
    });
    const result = { id: row.id, asOf: input.asOf, stated: toMajorNumber(stated, cur), books: toMajorNumber(books, cur), difference: toMajorNumber(stated - books, cur), matched: stated === books };
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "balance_check.record", entityType: "BalanceCheck", entityId: row.id, after: { ...result, financialAccountId: fa.id, note: row.note } });
    return result;
  });
}
