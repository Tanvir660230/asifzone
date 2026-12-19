import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../config/prisma";
import { asOwner, purgeFinanceTables, RUN } from "../../test-fixtures";
import { ensureCommerceAccounting } from "./commerce-setup.service";
import { getFinanceContext } from "./finance-context";
import { financeTransaction } from "./finance-tx";
import type { FinanceActor } from "./finance-audit";

// Audit 2026-12-19: one supplier lot or count day makes many "stock received, no value" rows. The owner can acknowledge
// the whole group with one note — each still gets its own acknowledgement and audit row, and nothing is posted.

const SYSTEM: FinanceActor = { type: "SYSTEM", label: "test" };
const ids: string[] = [];

beforeAll(async () => {
  await purgeFinanceTables();
  await ensureCommerceAccounting(SYSTEM);
  const { business, brand } = await getFinanceContext();
  for (const [i, status] of (["OPEN", "OPEN", "ACKNOWLEDGED"] as const).entries()) {
    // The database refuses a finance change without its audit row in the same transaction.
    const e = await financeTransaction(async (tx) => {
      const row = await tx.financeException.create({
        data: {
          businessId: business.id, brandId: brand.id, kind: "UNVALUED_STOCK_RECEIPT", status, key: `stock:test-${RUN}-${i}`,
          sourceType: "StockMovement", sourceId: `test-${RUN}-${i}`, title: `YG test lot ${i}`, details: { note: "YG test lot", change: 2 },
        },
      });
      await tx.financeAuditEntry.create({ data: { businessId: business.id, actorType: "SYSTEM", actorLabel: "test", action: "exception.open", entityType: "FinanceException", entityId: row.id } });
      return row;
    });
    ids.push(e.id);
  }
});

afterAll(async () => {
  await purgeFinanceTables();
  await prisma.$disconnect();
});

describe("acknowledging a group of exceptions", () => {
  it("acknowledges the open ones, skips handled or unknown ones, audits each, posts nothing", async () => {
    const owner = await asOwner();
    const journalsBefore = await prisma.journalEntry.count();

    const res = await owner.post("/api/v1/finance/exceptions/acknowledge-many", { ids: [...ids, "nope-not-an-id"], note: "Covered by the YG bill for this lot" });
    expect(res.status).toBe(200);
    expect(res.body.acknowledged).toBe(2);
    expect(res.body.skipped.sort()).toEqual([ids[2], "nope-not-an-id"].sort());

    const rows = await prisma.financeException.findMany({ where: { id: { in: ids } } });
    expect(rows.every((r) => r.status === "ACKNOWLEDGED")).toBe(true);
    expect(rows.filter((r) => r.resolutionNote === "Covered by the YG bill for this lot")).toHaveLength(2);
    expect(await prisma.financeAuditEntry.count({ where: { action: "exception.acknowledge", entityId: { in: ids.slice(0, 2) } } })).toBe(2);
    expect(await prisma.journalEntry.count()).toBe(journalsBefore);
  });

  it("needs a note and at least one id", async () => {
    const owner = await asOwner();
    expect((await owner.post("/api/v1/finance/exceptions/acknowledge-many", { ids: [ids[0]], note: "x" })).status).toBe(400);
    expect((await owner.post("/api/v1/finance/exceptions/acknowledge-many", { ids: [], note: "fine note" })).status).toBe(400);
  });
});
