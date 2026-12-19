/**
 * ERP OS W5 P3 — a tailor's or factory's account (docs/modules/manufacturing/REQUIREMENTS.md): the runs they work on,
 * the pieces they delivered, the business's fabric still with them, and the value of their work — what is approved and
 * what is not billed yet. Read-only, derived from production orders, custody lines and cost entries; paying stays in
 * payables (the supplier's account), so money is never recorded twice.
 */
import { prisma } from "../../config/prisma";
import { getFinanceContext } from "../finance/finance-context";
import { financeError, toMajorNumber, toMinor } from "../finance/finance-values";
import { moNumber } from "./production-orders.service";

const CLOSED_OR_CANCELLED = ["CLOSED", "CANCELLED"];

/** Everyone who has made something for the store, with open runs first. */
export async function listProducers() {
  const { business } = await getFinanceContext();
  const orders = await prisma.productionOrder.findMany({
    where: { businessId: business.id, producerSupplierId: { not: null }, status: { not: "CANCELLED" } },
    select: { status: true, producer: { select: { id: true, code: true, displayName: true, phone: true } }, lines: { select: { plannedQty: true, deliveredQty: true } } },
  });
  const by = new Map<string, { producer: { id: string; code: string; displayName: string; phone: string | null }; openRuns: number; runs: number; piecesDue: number }>();
  for (const o of orders) {
    const p = o.producer!;
    const row = by.get(p.id) ?? { producer: p, openRuns: 0, runs: 0, piecesDue: 0 };
    row.runs += 1;
    if (!CLOSED_OR_CANCELLED.includes(o.status) && o.status !== "DRAFT") {
      row.openRuns += 1;
      row.piecesDue += o.lines.reduce((n, l) => n + Math.max(0, l.plannedQty - l.deliveredQty), 0);
    }
    by.set(p.id, row);
  }
  return { producers: [...by.values()].sort((a, b) => b.openRuns - a.openRuns || a.producer.displayName.localeCompare(b.producer.displayName)) };
}

export async function producerAccount(supplierId: string, opts: { canSeeCost: boolean }) {
  const { business } = await getFinanceContext();
  const cur = business.baseCurrency;
  const producer = await prisma.supplier.findFirst({ where: { id: supplierId, businessId: business.id }, select: { id: true, code: true, displayName: true, phone: true } });
  if (!producer) throw financeError(404, "SUPPLIER_NOT_FOUND", "Tailor or factory not found");

  const [orders, held, costs] = await Promise.all([
    prisma.productionOrder.findMany({
      where: { businessId: business.id, producerSupplierId: supplierId, status: { not: "CANCELLED" } },
      orderBy: { orderDate: "desc" },
      take: 100,
      select: {
        id: true, number: true, status: true, expectedDate: true,
        product: { select: { id: true, name: true } },
        lines: { select: { plannedQty: true, deliveredQty: true, acceptedQty: true, rejectedQty: true, reworkQty: true } },
      },
    }),
    // The business's materials issued to this producer and not yet consumed, returned or scrapped.
    prisma.productionMaterialLine.findMany({
      where: { suppliedBy: "BUSINESS", productionOrder: { businessId: business.id, producerSupplierId: supplierId, status: { notIn: ["CANCELLED"] } }, issuedQty: { gt: 0 } },
      select: { issuedQty: true, returnedQty: true, consumedQty: true, scrappedQty: true, materialVariant: { select: { id: true, size: true, color: true, product: { select: { name: true, stockUnit: true } } } } },
    }),
    opts.canSeeCost
      ? prisma.productionCostEntry.findMany({
          where: { supplierId, status: { in: ["DRAFT", "APPROVED"] }, productionOrder: { businessId: business.id } },
          select: { status: true, amount: true, invoiceLines: { where: { invoice: { status: "POSTED" } }, select: { id: true } } },
        })
      : Promise.resolve(null),
  ]);

  const materials = new Map<string, { variantId: string; name: string; unit: string; quantity: number }>();
  for (const l of held) {
    const left = l.issuedQty - l.returnedQty - l.consumedQty - l.scrappedQty;
    if (left <= 0) continue;
    const v = l.materialVariant;
    const label = [v.product.name, v.size, v.color].filter((x) => x && x !== "Default").join(" · ");
    const row = materials.get(v.id) ?? { variantId: v.id, name: label, unit: v.product.stockUnit ?? "pcs", quantity: 0 };
    row.quantity += left;
    materials.set(v.id, row);
  }

  let work: { approved: number; notBilled: number; awaitingApproval: number } | null = null;
  if (costs) {
    let approved = 0, notBilled = 0, draft = 0;
    for (const c of costs) {
      const m = toMinor(c.amount, cur);
      if (c.status === "DRAFT") draft += m;
      else {
        approved += m;
        if (!c.invoiceLines.length) notBilled += m;
      }
    }
    work = { approved: toMajorNumber(approved, cur), notBilled: toMajorNumber(notBilled, cur), awaitingApproval: toMajorNumber(draft, cur) };
  }

  const runs = orders.map((o) => {
    const sum = (k: "plannedQty" | "deliveredQty" | "acceptedQty" | "rejectedQty" | "reworkQty") => o.lines.reduce((n, l) => n + l[k], 0);
    return { id: o.id, number: moNumber(o.number), status: o.status, product: o.product, expectedDate: o.expectedDate?.toISOString().slice(0, 10) ?? null, planned: sum("plannedQty"), delivered: sum("deliveredQty"), accepted: sum("acceptedQty"), rejected: sum("rejectedQty"), rework: sum("reworkQty") };
  });
  const open = runs.filter((r) => !CLOSED_OR_CANCELLED.includes(r.status) && r.status !== "DRAFT");
  return {
    producer,
    totals: {
      openRuns: open.length,
      piecesDue: open.reduce((n, r) => n + Math.max(0, r.planned - r.delivered), 0),
      delivered: runs.reduce((n, r) => n + r.delivered, 0),
      accepted: runs.reduce((n, r) => n + r.accepted, 0),
      rejected: runs.reduce((n, r) => n + r.rejected, 0),
    },
    materialsWithThem: [...materials.values()].sort((a, b) => a.name.localeCompare(b.name)),
    work,
    runs,
  };
}
