/**
 * A sale handed over in the shop and paid in cash (admin "Create order" › Sold in the shop). The order itself is created
 * paid (MANUAL) and delivered at once; this puts its cash where it really is, so nobody has to move it by hand later:
 *
 *   1. the order is posted (sale + payment into manual-receipts clearing), then
 *   2. a settlement moves exactly the order's total from manual-receipts clearing into the shop's cash account, and
 *   3. when the owner kept the cash, the same amount leaves that cash account as the owner's drawing (owner money).
 *
 * Each step is idempotent per order (settlement / movement keys carry the order id), so a retry never moves cash twice.
 * Before the books start nothing is posted — the payment simply waits in clearing like any other manual receipt.
 */
import { prisma } from "../../config/prisma";
import { businessToday, getFinanceContext } from "./finance-context";
import { booksStarted } from "./finance-facts";
import { projectOrder } from "./commerce-accounting.service";
import { createSettlement, postSettlement } from "./settlements.service";
import { ownerMoney } from "./partner-profit.service";
import type { FinanceActor } from "./finance-audit";

export type ShopCashTo = "CASH" | "OWNER";

export interface ShopCashResult {
  /** Why nothing was moved, when nothing was. */
  skipped?: "BOOKS_NOT_STARTED" | "NO_CASH_ACCOUNT" | "NOTHING_PAID";
  cashAccount?: { id: string; name: string };
  settlementId?: string;
  ownerMovementId?: string;
}

/** The shop's cash account: the one asked for, else the oldest active CASH account. */
async function cashAccountOf(businessId: string, financialAccountId?: string | null) {
  return prisma.financialAccount.findFirst({
    where: { businessId, kind: "CASH", isActive: true, ...(financialAccountId ? { id: financialAccountId } : {}) },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true },
  });
}

async function manualClearingOf(businessId: string) {
  const mapping = await prisma.accountMapping.findUnique({ where: { businessId_key: { businessId, key: "clearing.manual_receipts" } } });
  if (!mapping) return null;
  return prisma.financialAccount.findFirst({ where: { businessId, ledgerAccountId: mapping.accountId }, select: { id: true } });
}

export async function settleShopCashSale(
  orderId: string,
  input: { to: ShopCashTo; financialAccountId?: string | null },
  actor: FinanceActor,
): Promise<ShopCashResult> {
  const ctx = await getFinanceContext();
  if (!(await booksStarted(ctx))) return { skipped: "BOOKS_NOT_STARTED" };
  const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, select: { orderNumber: true, total: true } });
  const amount = Number(order.total);
  if (!(amount > 0)) return { skipped: "NOTHING_PAID" };
  const cash = await cashAccountOf(ctx.business.id, input.financialAccountId);
  if (!cash) return { skipped: "NO_CASH_ACCOUNT" };

  // The sale and its payment must be in the books before the cash leaves clearing.
  await projectOrder(orderId, { process: true });
  const clearing = await manualClearingOf(ctx.business.id);
  if (!clearing) return { skipped: "NO_CASH_ACCOUNT" };
  const date = businessToday(ctx.business);

  const { settlement } = await createSettlement(
    {
      clearingFinancialAccountId: clearing.id,
      destinationFinancialAccountId: cash.id,
      settlementDate: date,
      reference: `SHOP-CASH-${order.orderNumber}`,
      evidence: "Paid in cash in the shop",
      grossAmount: amount,
      netAmount: amount,
      feeAmount: 0,
      lines: [{ orderNumber: order.orderNumber, amount, fee: 0, adjustment: 0 }],
    },
    actor,
    `shop-cash:${orderId}`,
  );
  if (settlement.status === "DRAFT") await postSettlement(settlement.id, actor);

  const result: ShopCashResult = { cashAccount: cash, settlementId: settlement.id };
  if (input.to === "OWNER") {
    const moved = await ownerMoney(
      { kind: "WITHDRAW", financialAccountId: cash.id, amount, date, method: "CASH", note: `kept the cash of in-shop sale ${order.orderNumber}` },
      actor,
      `shop-cash-owner:${orderId}`,
    );
    result.ownerMovementId = moved.movement.id;
  }
  return result;
}
