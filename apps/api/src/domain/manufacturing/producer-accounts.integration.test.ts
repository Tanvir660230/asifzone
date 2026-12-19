import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PERMISSIONS } from "@clothing-brand/shared";
import { cleanupFixtures, createStockedProduct, ownerId, purgeFinanceTables } from "../../test-fixtures";
import { getFinanceContext } from "../finance/finance-context";
import { createSupplier } from "../finance/suppliers.service";
import type { FinanceActor } from "../finance/finance-audit";
import { ensureManufacturingSetup, listCostCategories } from "./manufacturing-setup.service";
import { approveProductionOrder, createProductionOrder } from "./production-orders.service";
import { createCostEntry } from "./production-costs.service";
import { listProducers, producerAccount } from "./producer-accounts.service";

// ERP OS W5 P3: a tailor's account — their runs, pieces due, and the value of their work (approved, not billed, waiting
// for approval). Read-only; costs only for someone who may see them.

let OWNER: FinanceActor;
const SEE = { canSeeCost: true };
let tailorId = "";
let otherId = "";

beforeAll(async () => {
  await purgeFinanceTables();
  const owner = await ownerId();
  OWNER = { type: "ADMIN", adminId: owner, label: "owner@test", permissions: [...PERMISSIONS] };
  await getFinanceContext();
  await ensureManufacturingSetup(OWNER);
  tailorId = (await createSupplier({ legalName: "Rahim Tailors", paymentTermsDays: 0 } as never, OWNER)).id;
  otherId = (await createSupplier({ legalName: "Idle Factory", paymentTermsDays: 0 } as never, OWNER)).id;
  const p = await createStockedProduct({ stocks: [0, 0], basePrice: 1500 });
  const open = await createProductionOrder({ productId: p.product.id, producerSupplierId: tailorId, lines: [{ variantId: p.variants[0]!.id, plannedQty: 40 }] }, OWNER, SEE);
  await approveProductionOrder(open.id, OWNER, SEE);
  await createProductionOrder({ productId: p.product.id, producerSupplierId: tailorId, lines: [{ variantId: p.variants[1]!.id, plannedQty: 10 }] }, OWNER, SEE); // a draft
  const sewing = (await listCostCategories(true)).categories.find((c) => c.code === "CMT")!;
  await createCostEntry(open.id, { categoryId: sewing.id, supplierId: tailorId, reference: "R-1", description: "Stitching 40 panjabi", quantity: "40", unitRate: "120" }, OWNER);
}, 60_000);

afterAll(async () => {
  await purgeFinanceTables();
  await cleanupFixtures();
});

describe("tailor and factory accounts", () => {
  it("lists everyone who makes things for the store, with open runs first", async () => {
    const { producers } = await listProducers();
    const rahim = producers.find((p) => p.producer.id === tailorId)!;
    expect(rahim).toMatchObject({ runs: 2, openRuns: 1, piecesDue: 40 });
    expect(producers.some((p) => p.producer.id === otherId)).toBe(false); // never made anything
  });

  it("an account shows the runs, pieces due and work waiting for approval", async () => {
    const a = await producerAccount(tailorId, SEE);
    expect(a.producer.displayName).toBe("Rahim Tailors");
    expect(a.totals).toMatchObject({ openRuns: 1, piecesDue: 40, delivered: 0 });
    expect(a.runs).toHaveLength(2);
    expect(a.runs[0]!.number).toMatch(/^MO-\d{6}$/);
    expect(a.work).toEqual({ approved: 0, notBilled: 0, awaitingApproval: 4800 });
    expect(a.materialsWithThem).toEqual([]);
  });

  it("hides money from someone without costing access, and 404s an unknown producer", async () => {
    expect((await producerAccount(tailorId, { canSeeCost: false })).work).toBeNull();
    await expect(producerAccount("nope", SEE)).rejects.toMatchObject({ statusCode: 404 });
  });
});
