import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "../../config/prisma";
import { checkout, cleanupFixtures, createStockedProduct, markOpeningPostedInTx, ownerId, purgeFinanceTables, trackOrder } from "../../test-fixtures";
import { createManualOrder } from "../../modules/orders/order.service";
import { financeTransaction } from "./finance-tx";
import { getFinanceContext } from "./finance-context";
import { syncCommerce } from "./commerce-accounting.service";
import { createFinancialAccount } from "./financial-accounts.service";
import type { FinanceActor } from "./finance-audit";

// Sold in the shop (docs/SHOP_CASH_SALE.md): an admin order paid in cash and handed over at the counter is delivered at
// once, and its cash lands in the shop's cash account — or, when the owner kept it, leaves again as the owner's drawing.

const OWNER_PERMS = ["orders.manage", "orders.adjust_price", "finance.read", "finance.transact", "finance.post", "finance.sensitive", "finance.approve_high_value"];
let admin: string;
let cashId: string;

async function balanceOf(financialAccountId: string): Promise<number> {
  const fa = await prisma.financialAccount.findUniqueOrThrow({ where: { id: financialAccountId } });
  const lines = await prisma.journalLine.findMany({ where: { accountId: fa.ledgerAccountId, entry: { status: "POSTED" } } });
  return Math.round(lines.reduce((s, l) => s + Number(l.debit) - Number(l.credit), 0) * 100) / 100;
}
async function manualClearingId() {
  const { business } = await getFinanceContext();
  const m = await prisma.accountMapping.findUniqueOrThrow({ where: { businessId_key: { businessId: business.id, key: "clearing.manual_receipts" } } });
  return (await prisma.financialAccount.findFirstOrThrow({ where: { businessId: business.id, ledgerAccountId: m.accountId } })).id;
}
async function shopSale(price: number, extra: Record<string, unknown> = {}, perms = OWNER_PERMS) {
  const p = await createStockedProduct({ stocks: [5], basePrice: price });
  const body = { ...checkout([{ variantId: p.variants[0]!.id, quantity: 1 }]), paymentMethod: "COD" as const, soldInShop: true, ...extra };
  const o = await createManualOrder(body as never, admin, null, perms);
  trackOrder(o.id);
  return o as typeof o & { shopCash?: Record<string, unknown> };
}

beforeAll(async () => {
  await purgeFinanceTables();
  admin = await ownerId();
  const ctx = await getFinanceContext();
  await financeTransaction(async (tx) => {
    await tx.financeBusiness.update({ where: { id: ctx.business.id }, data: { openingDate: new Date("2026-01-01T00:00:00Z") } });
    await tx.financeAuditEntry.create({ data: { businessId: ctx.business.id, actorType: "SYSTEM", actorLabel: "test", action: "business.update", entityType: "FinanceBusiness", entityId: ctx.business.id } });
    await markOpeningPostedInTx(tx, ctx.business.id, new Date("2026-01-01T00:00:00Z"));
  });
  expect((await syncCommerce()).skipped).toBeUndefined();
  const actor: FinanceActor = { type: "ADMIN", adminId: admin, label: "owner", permissions: OWNER_PERMS };
  const made = await createFinancialAccount({ kind: "CASH", name: "Cash box" }, actor);
  cashId = (made as { financialAccount?: { id: string }; id?: string }).financialAccount?.id ?? (made as { id: string }).id;
});

afterAll(async () => {
  await purgeFinanceTables();
  await cleanupFixtures();
});

describe("sold in the shop", () => {
  it("is paid, delivered with no delivery charge, and its cash lands in the cash box", async () => {
    const before = await balanceOf(cashId);
    const o = await shopSale(1500);
    expect(o.status).toBe("DELIVERED");
    expect(o.paymentStatus).toBe("PAID");
    expect(Number(o.total)).toBe(1500);
    expect(o.courierConsignmentId).toBeNull();
    expect(o.shopCash).toMatchObject({ cashAccount: { id: cashId } });
    expect(await balanceOf(cashId)).toBe(before + 1500);
    const settlement = await prisma.clearingSettlement.findFirstOrThrow({ where: { reference: `SHOP-CASH-${o.orderNumber}` } });
    expect(settlement.status).toBe("POSTED");
    expect(settlement.clearingFinancialAccountId).toBe(await manualClearingId());
  });

  it("the owner keeping the cash makes it the owner's drawing: the cash box ends where it started", async () => {
    const before = await balanceOf(cashId);
    const o = await shopSale(900, { shopCashTo: "OWNER", finalTotal: 900 });
    expect(o.status).toBe("DELIVERED");
    expect(o.shopCash).toMatchObject({ cashAccount: { id: cashId } });
    expect(typeof o.shopCash?.ownerMovementId).toBe("string");
    expect(await balanceOf(cashId)).toBe(before);
    const m = await prisma.treasuryMovement.findUniqueOrThrow({ where: { id: o.shopCash!.ownerMovementId as string } });
    expect(m.kind).toBe("WITHDRAWAL");
    expect(Number(m.amount)).toBe(900);
  });

  it("only someone with Owner money rights can say the owner kept the cash — nothing is created otherwise", async () => {
    const staff = ["orders.manage"];
    const count = await prisma.order.count();
    await expect(shopSale(800, { shopCashTo: "OWNER" }, staff)).rejects.toMatchObject({ statusCode: 403 });
    expect(await prisma.order.count()).toBe(count);
  });

  it("staff without Adjust price can still sell in the shop (no delivery charge is not a price change)", async () => {
    const o = await shopSale(700, {}, ["orders.manage"]);
    expect(o.status).toBe("DELIVERED");
    expect(Number(o.total)).toBe(700);
  });
});
