/**
 * The owner's home (docs/FINANCE_OWNER_HOME.md): the four questions an owner asks, answered from the books in one call.
 *   1. How did the month go?   sales, and where each taka of it went — goods, delivery, ads, other costs, profit.
 *   2. Where is the money?     with whom (cash, bank, wallets), owed to us (courier, gateways, customers), in stock,
 *                              paid in advance.
 *   3. Who is owed what?       the owner's money in and out; each partner's share owed and the running month's estimate.
 *   4. What needs me?          only things with an action: a payout waiting, a partner to pay, a renewal, the books.
 * Every figure comes from the existing statements and services; nothing here posts.
 */
import { addDays } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { businessToday, getFinanceContext } from "./finance-context";
import { booksStarted } from "./finance-facts";
import { toMajorNumber, toMinor, type FinanceViewer } from "./finance-values";
import { incomeStatement } from "./statements.service";
import { moneyMap } from "./custody.service";
import { profitShareOverview } from "./partner-profit.service";
import { ownerSummary } from "./partner-statement.service";
import { listRenewals } from "./finance-center.service";

type Month = { key: string; from: string; to: string };

function monthOf(key: string, today: string): Month {
  const from = `${key}-01`;
  const [y, m] = key.split("-").map(Number) as [number, number];
  const end = addDays(m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`, -1);
  return { key, from, to: end < today ? end : today };
}
const previousKey = (key: string) => {
  const [y, m] = key.split("-").map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};

/** A month's income statement folded into the owner's words. Costs are positive amounts. */
async function monthStory(month: Month, viewer: FinanceViewer, keyOf: Map<string, string>, cur: string) {
  const s = await incomeStatement({ from: month.from, to: month.to }, viewer);
  const cur_ = s.current;
  const section = (k: string) => cur_.sections.find((x) => x.key === k);
  const minor = (v: number) => toMinor(Math.abs(v), cur) * Math.sign(v);
  const sales = minor(section("revenue")?.total ?? 0);
  const goods = minor(section("cogs")?.total ?? 0);
  let delivery = 0, ads = 0, other = 0;
  for (const l of section("expenses")?.lines ?? []) {
    const key = l.accountId ? keyOf.get(l.accountId) : undefined;
    if (key === "expense.courier_fees" || key === "expense.freight_in") delivery += minor(l.amount);
    else if (key === "expense.advertising") ads += minor(l.amount);
    else other += minor(l.amount);
  }
  other += minor(section("otherExpenses")?.total ?? 0) - minor(section("otherIncome")?.total ?? 0);
  const profit = minor(cur_.netProfit);
  const m = (v: number) => toMajorNumber(v, cur);
  return { month: month.key, from: month.from, to: month.to, sales: m(sales), goods: m(goods), delivery: m(delivery), ads: m(ads), other: m(other), profit: m(profit) };
}

export async function ownerHome(q: { month?: string }, viewer: FinanceViewer) {
  const ctx = await getFinanceContext();
  const { business } = ctx;
  const cur = business.baseCurrency;
  const today = businessToday(business);
  const key = q.month ?? today.slice(0, 7);
  const started = await booksStarted(ctx);
  const mappings = await prisma.accountMapping.findMany({ where: { businessId: business.id }, select: { key: true, accountId: true } });
  const keyOf = new Map(mappings.map((x) => [x.accountId, x.key]));

  // Six months ending with the one asked for (design wave D13): the asked month and the one before are the cards
  // above; the four before them only feed the trend line, so only their sales and profit are kept.
  const keys = [key];
  while (keys.length < 6) keys.unshift(previousKey(keys[0]!));
  const [stories, map] = await Promise.all([Promise.all(keys.map((k) => monthStory(monthOf(k, today), viewer, keyOf, cur))), moneyMap({}, viewer)]);
  const month = stories[5]!;
  const last = stories[4]!;
  const trend = stories.map((s) => ({ month: s.month, sales: s.sales, profit: s.profit }));
  const t = map.totals;
  const money = {
    withUs: { cash: t.cash, bank: t.bank, wallets: t.wallets, total: toMajorNumber(toMinor(t.cash + t.bank + t.wallets, cur), cur) },
    owedToUs: { courier: t.courierReceivable, gateways: t.gatewayReceivable, customers: t.customerReceivables + t.otherReceivable },
    inBusiness: { stock: t.inventory + t.workInProgress, prepaid: t.prepaid, adAccounts: t.adAccounts },
    weOwe: { suppliers: t.suppliersOwed + t.goodsNotInvoiced, owner: t.ownerToRepay, loans: t.loans, storeCredit: t.storeCredit },
  };

  // People — only for the owner (finance.sensitive). The same figures as Owner & partners (partner-statement.service):
  // the owner's net capital and drawings side by side, never added up; each partner's owed / waiting / payable now.
  let people: null | {
    owner: { name: string; netCapital: number; drawings: number; asOf: string } | null;
    partners: Array<{ id: string; name: string; sharePct: number | null; status: string; owed: number; pending: number; available: number; paidInAdvance: number; earned: number; paid: number; runningMonth: { period: string; profitSoFar: number; shareSoFar: number } | null }>;
  } = null;
  if (viewer.sensitive) {
    const [o, shares] = await Promise.all([ownerSummary(), profitShareOverview()]);
    people = {
      owner: o.partnerId ? { name: o.name!, netCapital: o.netCapital, drawings: o.drawings, asOf: o.asOf } : null,
      partners: shares.partners
        .filter((p) => p.status !== "LEFT" || p.balances.postedPayable !== 0 || p.balances.pendingCommitments !== 0)
        .map((p) => ({
          id: p.partnerId, name: p.name, sharePct: p.sharePct, status: p.status,
          owed: p.balances.postedPayable, pending: p.balances.pendingCommitments, available: p.balances.availableToPay, paidInAdvance: p.balances.paidInAdvance,
          earned: p.balances.finalizedEarnings, paid: p.balances.paymentsCompleted, runningMonth: p.runningMonth,
        })),
    };
  }

  // What needs the owner — each with where to do it.
  const todo: Array<{ kind: string; count?: number; amount?: number; name?: string; date?: string; partnerId?: string; href: string }> = [];
  if (!started) todo.push({ kind: "BOOKS_NOT_STARTED", href: "/admin/finance/opening" });
  const drafts = await prisma.clearingSettlement.findMany({ where: { businessId: business.id, status: "DRAFT" }, select: { netAmount: true } });
  if (drafts.length) todo.push({ kind: "PAYOUT_WAITING", count: drafts.length, amount: toMajorNumber(drafts.reduce((s, d) => s + toMinor(d.netAmount, cur), 0), cur), href: "/admin/finance/courier" });
  for (const p of people?.partners ?? []) if (p.available > 0) todo.push({ kind: "PAY_PARTNER", name: p.name, amount: p.available, partnerId: p.id, href: "/admin/finance/equity" });
  for (const r of await listRenewals()) {
    if (r.status === "RENEW_SOON" || r.status === "EXPIRED") todo.push({ kind: r.status === "EXPIRED" ? "EXPIRED" : "RENEW_SOON", name: r.name, date: r.serviceEnd, amount: r.renewalAmount ?? r.amount, href: "/admin/finance/prepaid" });
  }
  const pending = await prisma.treasuryMovement.count({ where: { businessId: business.id, status: "PENDING_APPROVAL" } });
  if (pending) todo.push({ kind: "APPROVE_MONEY", count: pending, href: "/admin/finance/accounts" });

  return { currency: cur, today, booksStarted: started, month, lastMonth: last, trend, money, people, todo };
}
