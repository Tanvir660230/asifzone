/**
 * ERP OS W5 P2 — production stages (docs/modules/manufacturing/REQUIREMENTS.md): the steps a piece goes through before
 * it is delivered, e.g. Cutting → Sewing → Finishing. Stages are configurable data; moves are append-only progress.
 *
 * Progress only: nothing here moves stock, values it or posts to the books. Finished pieces still enter stock at
 * delivery (production receipts, M4), with QC there.
 */
import { prisma, type AppTransactionClient } from "../../config/prisma";
import { recordFinanceAudit, type FinanceActor } from "../finance/finance-audit";
import { getFinanceContext } from "../finance/finance-context";
import { financeError } from "../finance/finance-values";
import { financeTransaction } from "../finance/finance-tx";

/** Seeded by the manufacturing set-up when a business has no stage yet; renamed and reordered by the owner. */
export const DEFAULT_PRODUCTION_STAGES = ["Cutting", "Sewing", "Finishing"] as const;

/** Runs whose pieces are being made: approved and not yet fully delivered, closed or cancelled. */
const MOVABLE_STATUSES = new Set(["APPROVED", "IN_PRODUCTION", "PARTIALLY_RECEIVED"]);

export async function ensureDefaultStagesInTx(tx: AppTransactionClient, businessId: string): Promise<string[]> {
  if (await tx.productionStage.count({ where: { businessId } })) return [];
  await tx.productionStage.createMany({ data: DEFAULT_PRODUCTION_STAGES.map((name, i) => ({ businessId, name, sortOrder: i })) });
  return DEFAULT_PRODUCTION_STAGES.map((n) => `stage ${n}`);
}

export async function listStages(activeOnly = false) {
  const { business } = await getFinanceContext();
  return {
    stages: await prisma.productionStage.findMany({
      where: { businessId: business.id, ...(activeOnly ? { isActive: true } : {}) },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { id: true, name: true, sortOrder: true, isActive: true },
    }),
  };
}

export async function createStage(input: { name: string }, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  return financeTransaction(async (tx) => {
    const max = await tx.productionStage.aggregate({ where: { businessId: business.id }, _max: { sortOrder: true } });
    const row = await tx.productionStage.create({ data: { businessId: business.id, name: input.name, sortOrder: (max._max.sortOrder ?? -1) + 1 } });
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "production_stage.create", entityType: "ProductionStage", entityId: row.id, after: row });
    return row;
  });
}

export async function updateStage(id: string, input: { name?: string; isActive?: boolean; sortOrder?: number }, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  return financeTransaction(async (tx) => {
    const before = await tx.productionStage.findFirst({ where: { id, businessId: business.id } });
    if (!before) throw financeError(404, "PRODUCTION_STAGE_NOT_FOUND", "Stage not found");
    const after = await tx.productionStage.update({ where: { id }, data: input });
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "production_stage.update", entityType: "ProductionStage", entityId: id, before, after });
    return after;
  });
}

export interface StageProgress {
  plannedUnits: number;
  deliveredUnits: number;
  notStarted: number;
  canMove: boolean;
  stages: Array<{ id: string; name: string; isActive: boolean; reached: number; atStage: number }>;
  /** Per size (ERP OS W5): each run line, counted from the moves that name it. Shown once `bySize`. */
  lines: Array<{ id: string; label: string; plannedUnits: number; deliveredUnits: number; notStarted: number; stages: Array<{ id: string; reached: number; atStage: number }> }>;
  /** Any move names a size: the run is tracked per size. */
  bySize: boolean;
  /** Moves counted for the whole run, without a size (all moves, until sizes are used). */
  wholeRunMoves: number;
  moves: Array<{ id: string; stageName: string; lineLabel: string | null; quantity: number; note: string | null; actorLabel: string | null; createdAt: string }>;
}

/** "M", "M · Black" — the size, then the colour when the product has more than one. */
function lineLabel(v: { size: string; sizeLabel: string | null; color: string }, colours: number) {
  const size = v.sizeLabel || v.size;
  return colours > 1 && v.color ? `${size} · ${v.color}` : size;
}

/** Pieces at each stage from how many reached it and how many reached the next (the last: delivered). */
function atStages(shown: { id: string }[], reachedOf: (id: string) => number, delivered: number) {
  return shown.map((s, i) => {
    const reached = reachedOf(s.id);
    const next = i + 1 < shown.length ? reachedOf(shown[i + 1]!.id) : delivered;
    return { id: s.id, reached, atStage: Math.max(0, reached - next) };
  });
}

async function progressIn(db: AppTransactionClient | typeof prisma, businessId: string, orderId: string): Promise<StageProgress> {
  const order = await db.productionOrder.findFirst({
    where: { id: orderId, businessId },
    select: { status: true, lines: { orderBy: { lineNo: "asc" }, select: { id: true, plannedQty: true, deliveredQty: true, variant: { select: { size: true, sizeLabel: true, color: true } } } } },
  });
  if (!order) throw financeError(404, "PRODUCTION_ORDER_NOT_FOUND", "Production order not found");
  const [stages, moves] = await Promise.all([
    db.productionStage.findMany({ where: { businessId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, name: true, isActive: true } }),
    db.productionStageMove.findMany({ where: { productionOrderId: orderId }, orderBy: { createdAt: "desc" }, select: { id: true, stageId: true, lineId: true, quantity: true, note: true, actorLabel: true, createdAt: true } }),
  ]);
  const reachedOf = new Map<string, number>();
  const lineReached = new Map<string, number>();
  for (const m of moves) {
    reachedOf.set(m.stageId, (reachedOf.get(m.stageId) ?? 0) + m.quantity);
    if (m.lineId) lineReached.set(`${m.lineId}:${m.stageId}`, (lineReached.get(`${m.lineId}:${m.stageId}`) ?? 0) + m.quantity);
  }
  // A deactivated stage stays in the view while it still holds pieces, so nothing silently disappears.
  const shown = stages.filter((s) => s.isActive || (reachedOf.get(s.id) ?? 0) !== 0);
  const plannedUnits = order.lines.reduce((n, l) => n + l.plannedQty, 0);
  const deliveredUnits = order.lines.reduce((n, l) => n + l.deliveredQty, 0);
  const nameOf = new Map(stages.map((s) => [s.id, s.name]));
  const colours = new Set(order.lines.map((l) => l.variant.color)).size;
  const labelOf = new Map(order.lines.map((l) => [l.id, lineLabel(l.variant, colours)]));
  const runStages = atStages(shown, (id) => reachedOf.get(id) ?? 0, deliveredUnits);
  return {
    plannedUnits,
    deliveredUnits,
    notStarted: Math.max(0, plannedUnits - (shown.length ? (reachedOf.get(shown[0]!.id) ?? 0) : 0)),
    canMove: MOVABLE_STATUSES.has(order.status),
    stages: shown.map((s, i) => ({ id: s.id, name: s.name, isActive: s.isActive, reached: runStages[i]!.reached, atStage: runStages[i]!.atStage })),
    lines: order.lines.map((l) => {
      const of = (stageId: string) => lineReached.get(`${l.id}:${stageId}`) ?? 0;
      return {
        id: l.id,
        label: labelOf.get(l.id)!,
        plannedUnits: l.plannedQty,
        deliveredUnits: l.deliveredQty,
        notStarted: Math.max(0, l.plannedQty - (shown.length ? of(shown[0]!.id) : 0)),
        stages: atStages(shown, of, l.deliveredQty),
      };
    }),
    bySize: moves.some((m) => m.lineId),
    wholeRunMoves: moves.filter((m) => !m.lineId).length,
    moves: moves.slice(0, 50).map((m) => ({
      id: m.id,
      stageName: nameOf.get(m.stageId) ?? "—",
      lineLabel: m.lineId ? (labelOf.get(m.lineId) ?? null) : null,
      quantity: m.quantity,
      note: m.note,
      actorLabel: m.actorLabel,
      createdAt: m.createdAt.toISOString(),
    })),
  };
}

export async function stageProgress(orderId: string): Promise<StageProgress> {
  const { business } = await getFinanceContext();
  return progressIn(prisma, business.id, orderId);
}

/**
 * Records that `quantity` pieces reached a stage (negative: a correction). A stage can't hold more pieces than reached
 * the stage before it (the first: the planned units), nor fewer than already went on to the next one.
 */
export async function moveToStage(orderId: string, input: { stageId: string; quantity: number; note?: string | null; lineId?: string | null }, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  return financeTransaction(async (tx) => {
    // Serialise moves on one run so two phones can't both pass the limit check.
    await tx.$queryRaw`SELECT id FROM "ProductionOrder" WHERE id = ${orderId} FOR UPDATE`;
    const before = await progressIn(tx, business.id, orderId);
    if (!before.canMove) throw financeError(409, "PRODUCTION_ORDER_NOT_IN_PRODUCTION", "Approve the run before recording its progress");
    const active = before.stages.filter((s) => s.isActive);
    const i = active.findIndex((s) => s.id === input.stageId);
    if (i < 0) throw financeError(404, "PRODUCTION_STAGE_NOT_FOUND", "Stage not found or switched off");
    const stage = active[i]!;
    const reached = stage.reached + input.quantity;
    const ceiling = i === 0 ? before.plannedUnits : active[i - 1]!.reached;
    const floor = i + 1 < active.length ? active[i + 1]!.reached : 0;
    if (reached > ceiling) {
      throw financeError(409, "STAGE_MORE_THAN_AVAILABLE", i === 0 ? `Only ${ceiling - stage.reached} more can start ${stage.name}` : `Only ${ceiling - stage.reached} more have finished ${active[i - 1]!.name}`);
    }
    if (reached < floor) throw financeError(409, "STAGE_BELOW_NEXT", `${floor} have already moved past ${stage.name}`);
    if (reached < 0) throw financeError(409, "STAGE_BELOW_ZERO", `${stage.name} has only ${stage.reached}`);
    // Per size: the same limits within the size — it can't pass more pieces than were planned, or reached the stage
    // before, for that size.
    if (input.lineId) {
      const line = before.lines.find((l) => l.id === input.lineId);
      if (!line) throw financeError(404, "PRODUCTION_LINE_NOT_FOUND", "That size isn't on this run");
      const of = (stageId: string) => line.stages.find((x) => x.id === stageId)?.reached ?? 0;
      const lineHas = of(stage.id) + input.quantity;
      const lineCeiling = i === 0 ? line.plannedUnits : of(active[i - 1]!.id);
      const lineFloor = i + 1 < active.length ? of(active[i + 1]!.id) : 0;
      if (lineHas > lineCeiling) {
        throw financeError(409, "STAGE_MORE_THAN_AVAILABLE", i === 0 ? `Only ${lineCeiling - of(stage.id)} more of size ${line.label} can start ${stage.name}` : `Only ${lineCeiling - of(stage.id)} more of size ${line.label} have finished ${active[i - 1]!.name}`);
      }
      if (lineHas < lineFloor) throw financeError(409, "STAGE_BELOW_NEXT", `${lineFloor} of size ${line.label} have already moved past ${stage.name}`);
      if (lineHas < 0) throw financeError(409, "STAGE_BELOW_ZERO", `${stage.name} has only ${of(stage.id)} of size ${line.label}`);
    }
    const row = await tx.productionStageMove.create({
      data: {
        productionOrderId: orderId,
        stageId: stage.id,
        lineId: input.lineId ?? null,
        quantity: input.quantity,
        note: input.note?.trim() || null,
        actorLabel: actor.label.slice(0, 120),
        createdByAdminId: actor.type === "ADMIN" ? actor.adminId : null,
      },
    });
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "production_stage.move", entityType: "ProductionOrder", entityId: orderId, after: row });
    return progressIn(tx, business.id, orderId);
  });
}
