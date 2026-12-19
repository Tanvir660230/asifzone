/**
 * Manufacturing admin API (/api/v1/manufacturing — docs/MANUFACTURING.md). Material quantities are whole stock units;
 * quantities per finished unit are decimal strings; money in major units. Costs come back null without costing.read.
 */
import { apiFetch } from "../api-client";

const BASE = "/api/v1/manufacturing";
const qs = (params: Record<string, string | number | undefined | null>) => {
  const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => [k, String(v)])).toString();
  return s ? `?${s}` : "";
};

export type ProductionOrderStatus = "DRAFT" | "APPROVED" | "IN_PRODUCTION" | "PARTIALLY_RECEIVED" | "RECEIVED" | "CLOSED" | "CANCELLED";
export type BomStatus = "DRAFT" | "APPROVED" | "ARCHIVED";
export type MaterialSupplier = "BUSINESS" | "PRODUCER";
export type MaterialType = "RAW" | "PACKAGING" | "CONSUMABLE";
export const MATERIAL_TYPE_LABEL: Record<MaterialType, string> = { RAW: "Raw material", PACKAGING: "Packaging", CONSUMABLE: "Consumable" };
export type CostGroup = "MATERIAL" | "LABOUR" | "EXTERNAL_SERVICE" | "OVERHEAD" | "OTHER";

export interface Material {
  id: string;
  name: string;
  stockUnit: string | null;
  description: string;
  referenceCost: number | null;
  archived: boolean;
  /** Raw, packaging or consumable (docs/MATERIALS_PURCHASING.md §1); null until someone sets it. */
  materialType: MaterialType | null;
  /** How it is bought — one `label` (litre, dozen, tola) is `factor` stock units. */
  purchaseUnits: Array<{ id?: string; label: string; factor: number }>;
  variants: Array<{ id: string; sku: string; spec: string; color: string; stock: number; averageCost: number | null; value: number | null }>;
}
export interface BomLine {
  id: string;
  lineNo: number;
  material: { variantId: string; sku: string; name: string; stockUnit: string; isMaterial: boolean };
  finishedVariant: { id: string; sku: string; label: string } | null;
  qtyPerUnit: string;
  wastagePct: string;
  suppliedBy: MaterialSupplier;
  notes: string | null;
}
export interface Bom {
  id: string;
  product: { id: string; name: string };
  version: number;
  status: BomStatus;
  name: string | null;
  notes: string | null;
  approvedAt: string | null;
  lines: BomLine[];
}
export interface CostCategory { id: string; code: string; name: string; group: CostGroup; isActive: boolean; sortOrder: number }
export interface ProductionMaterial {
  id: string;
  lineNo: number;
  materialVariantId: string;
  sku: string;
  name: string;
  stockUnit: string;
  suppliedBy: MaterialSupplier;
  fromBom: boolean;
  qtyPerUnit: string | null;
  wastagePct: string | null;
  plannedQty: number;
  inStock: number;
  shortfall: number;
  plannedUnitCost: number | null;
  plannedCost: number | null;
  issuedQty: number;
  returnedQty: number;
  consumedQty: number;
  scrappedQty: number;
  atProducer: number;
  issuedValue: number | null;
  returnedValue: number | null;
}
export interface ProductionOrder {
  id: string;
  number: string;
  status: ProductionOrderStatus;
  product: { id: string; name: string };
  producer: { id: string; code: string; displayName: string; status: string } | null;
  inHouse: boolean;
  bom: { id: string; version: number; status: BomStatus } | null;
  orderDate: string;
  expectedDate: string | null;
  terms: string | null;
  notes: string | null;
  approvedAt: string | null;
  cancelledReason: string | null;
  closedReason: string | null;
  plannedUnits: number;
  lines: Array<{ id: string; lineNo: number; variantId: string; sku: string; size: string; color: string; plannedQty: number; deliveredQty: number; acceptedQty: number; rejectedQty: number; reworkQty: number; outstanding: number }>;
  progress: { planned: number; delivered: number; accepted: number; rejected: number; rework: number; outstanding: number };
  receipts: ProductionReceiptSummary[];
  materials: ProductionMaterial[];
  plannedCosts: Array<{ id: string; category: { id: string; code: string; name: string; group: CostGroup }; amount: number | null; basis: string | null }>;
  planned: { materialCost: number; materialsWithoutCost: number; otherCost: number; totalCost: number; costPerUnit: number | null } | null;
  wip: { materials: number; costs: number; transferred: number; settled: number; total: number } | null;
  closedAt: string | null;
  closeChecklist: { materialsAtProducer: Array<{ sku: string; atProducer: number }>; draftCosts: number; draftReceipts: number };
  performance: { yieldPct: number | null; rejectionPct: number | null; reworkPct: number | null; fulfilmentPct: number | null; materialWastagePct: number | null; onTime: boolean | null };
  finalCost: {
    total: number;
    abnormalLoss: number;
    goods: number;
    perAcceptedUnit: number | null;
    perDeliveredUnit: number | null;
    materialWastage: number;
    settlements: ProductionSettlement[];
  } | null;
  costs: CostEntry[];
  comparison: {
    materials: { planned: number; actual: number; variance: number; plannedIncomplete: boolean };
    categories: Array<{ category: { id: string; code: string; name: string; group: CostGroup }; planned: number; actual: number; variance: number }>;
    total: { planned: number; actual: number; variance: number };
    pendingApproval: number;
  } | null;
  replayed?: boolean;
}
export interface ProductionSettlement {
  id: string;
  kind: "CLOSE" | "LATE_COST";
  createdAt: string;
  costEntryId: string | null;
  abnormalLossReason: string | null;
  residual: number;
  transfer: number;
  abnormalLoss: number;
  heldShare: number;
  soldShare: number;
}
export interface ProductionReceiptSummary {
  id: string;
  number: string;
  status: "DRAFT" | "POSTED" | "REVERSED";
  receiptDate: string;
  deliveryRef: string | null;
  inspectionNotes: string | null;
  reversalReason: string | null;
  provisionalUnitCost: number | null;
  delivered: number;
  accepted: number;
  rejected: number;
  rework: number;
  value: number | null;
}
export interface CostEntry {
  id: string;
  status: "DRAFT" | "APPROVED" | "VOID";
  category: { id: string; code: string; name: string; group: CostGroup };
  supplier: { id: string; code: string; displayName: string } | null;
  reference: string | null;
  description: string;
  costDate: string;
  quantity: string | null;
  unitRate: string | null;
  amount: number;
  evidence: string | null;
  createdByAdminId: string | null;
  voidReason: string | null;
}
export interface MaterialMove { id: string; kind: "ISSUE" | "RETURN"; quantity: number; value: number; valuationStatus: string; sku: string; name: string; stockUnit: string | null; overIssueReason: string | null; note: string | null; createdAt: string }
export interface ProducibleProduct { id: string; name: string; variants: Array<{ id: string; sku: string; size: string; color: string; stock: number }> }

export const manufacturingKeys = {
  all: ["manufacturing"] as const,
  status: () => ["manufacturing", "status"] as const,
  orders: (q: object) => ["manufacturing", "orders", q] as const,
  order: (id: string) => ["manufacturing", "orders", "detail", id] as const,
  moves: (id: string) => ["manufacturing", "orders", "moves", id] as const,
  overview: () => ["manufacturing", "overview"] as const,
  boms: (q: object) => ["manufacturing", "boms", q] as const,
  materials: (q: object) => ["manufacturing", "materials", q] as const,
  categories: () => ["manufacturing", "cost-categories"] as const,
  products: (q: string) => ["manufacturing", "products", q] as const,
};

export const manufacturingStatus = () => apiFetch<{ readiness: { ready: boolean; missing: string[] }; costCategories: number; stages: number; currency: string; costingActive: boolean }>(`${BASE}/status`);
export const setupManufacturing = () => apiFetch<{ changes: string[]; missing: string[] }>(`${BASE}/setup`, { method: "POST", body: {} });
export const searchProducts = (q: string) => apiFetch<{ products: ProducibleProduct[] }>(`${BASE}/products${qs({ q, take: 20 })}`);

export const listCostCategories = (activeOnly = false) => apiFetch<{ categories: CostCategory[] }>(`${BASE}/cost-categories${activeOnly ? "?activeOnly=true" : ""}`);
export const createCostCategory = (body: { code: string; name: string; group: CostGroup }) => apiFetch<CostCategory>(`${BASE}/cost-categories`, { method: "POST", body });
export const updateCostCategory = (id: string, body: Partial<Pick<CostCategory, "name" | "group" | "isActive" | "sortOrder">>) => apiFetch<CostCategory>(`${BASE}/cost-categories/${id}`, { method: "PATCH", body });

export const listMaterials = (q: { q?: string; includeArchived?: boolean } = {}) => apiFetch<{ materials: Material[] }>(`${BASE}/materials${qs({ q: q.q, includeArchived: q.includeArchived ? "true" : undefined })}`);
export const createMaterial = (body: Record<string, unknown>) => apiFetch<Material>(`${BASE}/materials`, { method: "POST", body });
export const updateMaterial = (id: string, body: Record<string, unknown>) => apiFetch<Material>(`${BASE}/materials/${id}`, { method: "PATCH", body });
/** Archive (only with no stock and no approved recipe, packing rule or open roll using it) or bring back. */
export const materialAction = (id: string, action: "archive" | "restore") => apiFetch<Material>(`${BASE}/materials/${id}/${action}`, { method: "POST", body: {} });

export const listBoms = (q: { productId?: string; status?: BomStatus } = {}) => apiFetch<{ boms: Bom[] }>(`${BASE}/boms${qs(q)}`);
export const createBom = (body: Record<string, unknown>) => apiFetch<Bom>(`${BASE}/boms`, { method: "POST", body });
export const updateBom = (id: string, body: Record<string, unknown>) => apiFetch<Bom>(`${BASE}/boms/${id}`, { method: "PATCH", body });
export const deleteBom = (id: string) => apiFetch<void>(`${BASE}/boms/${id}`, { method: "DELETE" });
export const bomAction = (id: string, action: "approve" | "archive" | "copy") => apiFetch<Bom>(`${BASE}/boms/${id}/${action}`, { method: "POST", body: {} });
/** What closed fills / production really used of each recipe material over the last `days`, against the need without wastage. */
export interface BomWastage { bomId: string; days: number; lines: Array<{ materialVariantId: string; orders: number; need: number; used: number; actualPct: number | null }> }
export const getBomWastage = (id: string) => apiFetch<BomWastage>(`${BASE}/boms/${id}/wastage`);

export const listProductionOrders = (q: { status?: string; q?: string; page?: number; pageSize?: number } = {}) =>
  apiFetch<{ total: number; productionOrders: ProductionOrder[] }>(`${BASE}/production-orders${qs(q)}`);
export const getProductionOrder = (id: string) => apiFetch<ProductionOrder>(`${BASE}/production-orders/${id}`);
export const createProductionOrder = (body: Record<string, unknown>) => apiFetch<ProductionOrder>(`${BASE}/production-orders`, { method: "POST", body });
export const updateProductionOrder = (id: string, body: Record<string, unknown>) => apiFetch<ProductionOrder>(`${BASE}/production-orders/${id}`, { method: "PATCH", body });
export const deleteProductionOrder = (id: string) => apiFetch<void>(`${BASE}/production-orders/${id}`, { method: "DELETE" });
export const productionOrderAction = (id: string, action: "approve" | "reopen" | "cancel", reason?: string) =>
  apiFetch<ProductionOrder>(`${BASE}/production-orders/${id}/${action}`, { method: "POST", body: reason ? { reason } : {} });

// ── M2: materials custody ─────────────────────────────────────────────────────────────────────────────────────────────
export const listMaterialMoves = (id: string) => apiFetch<{ moves: MaterialMove[] }>(`${BASE}/production-orders/${id}/moves`);
export const issueMaterials = (id: string, body: { lines: Array<{ materialLineId: string; quantity: number }>; note?: string | null; overIssueReason?: string | null }, idempotencyKey: string) =>
  apiFetch<ProductionOrder>(`${BASE}/production-orders/${id}/issue`, { method: "POST", body, idempotencyKey });
export const returnMaterials = (id: string, body: { lines: Array<{ materialLineId: string; quantity: number }>; note?: string | null }, idempotencyKey: string) =>
  apiFetch<ProductionOrder>(`${BASE}/production-orders/${id}/return`, { method: "POST", body, idempotencyKey });
export const declareMaterialUsage = (id: string, lines: Array<{ materialLineId: string; consumedQty: number; scrappedQty: number }>) =>
  apiFetch<ProductionOrder>(`${BASE}/production-orders/${id}/material-usage`, { method: "PUT", body: { lines } });

// ── M3: production costs ──────────────────────────────────────────────────────────────────────────────────────────────
export const createCostEntry = (orderId: string, body: Record<string, unknown>) => apiFetch<CostEntry>(`${BASE}/production-orders/${orderId}/costs`, { method: "POST", body });
export const updateCostEntry = (id: string, body: Record<string, unknown>) => apiFetch<CostEntry>(`${BASE}/production-costs/${id}`, { method: "PATCH", body });
export const deleteCostEntry = (id: string) => apiFetch<void>(`${BASE}/production-costs/${id}`, { method: "DELETE" });
export const approveCostEntry = (id: string) => apiFetch<CostEntry>(`${BASE}/production-costs/${id}/approve`, { method: "POST", body: {} });
export const voidCostEntry = (id: string, reason: string) => apiFetch<CostEntry>(`${BASE}/production-costs/${id}/void`, { method: "POST", body: { reason } });

// ── M4: deliveries and finished goods ─────────────────────────────────────────────────────────────────────────────────
export interface ReceiptLineInput { orderLineId: string; delivered: number; accepted: number; rejected: number; rework: number; rejectReason?: string | null }
export const createProductionReceipt = (orderId: string, body: { receiptDate?: string; deliveryRef?: string | null; inspectionNotes?: string | null; lines: ReceiptLineInput[] }) =>
  apiFetch<ProductionReceiptSummary>(`${BASE}/production-orders/${orderId}/receipts`, { method: "POST", body });
export const postProductionReceipt = (id: string, overReceiptReason?: string | null) => apiFetch<{ receipt: ProductionReceiptSummary; replayed: boolean }>(`${BASE}/production-receipts/${id}/post`, { method: "POST", body: overReceiptReason ? { overReceiptReason } : {} });
export const reverseProductionReceipt = (id: string, reason: string) => apiFetch<{ receipt: ProductionReceiptSummary }>(`${BASE}/production-receipts/${id}/reverse`, { method: "POST", body: { reason } });
export const deleteProductionReceipt = (id: string) => apiFetch<void>(`${BASE}/production-receipts/${id}`, { method: "DELETE" });

// ── M5: close, final cost, production overview ────────────────────────────────────────────────────────────────────────
export const closeProductionOrder = (id: string, body: { abnormalLoss?: number | null; abnormalLossReason?: string | null; note?: string | null }) =>
  apiFetch<ProductionOrder>(`${BASE}/production-orders/${id}/close`, { method: "POST", body });

export interface ManufacturingOverview {
  asOf: string;
  canSeeCost: boolean;
  byStatus: Partial<Record<ProductionOrderStatus, number>>;
  openOrders: number;
  openWip: number | null;
  open: Array<{ id: string; number: string; status: ProductionOrderStatus; product: { id: string; name: string }; producer: { id: string; displayName: string } | null; expectedDate: string | null; overdue: boolean; planned: number; accepted: number; outstanding: number; wip: number | null; readyToClose: boolean }>;
  producers: Array<{ producer: { id: string; code: string; displayName: string } | null; orders: number; delivered: number; accepted: number; yieldPct: number | null; rejectionPct: number | null; reworkPct: number | null; onTimePct: number | null; closedOrders: number; finalUnitCost: number | null }>;
  closed: Array<{ id: string; number: string; product: { id: string; name: string }; producer: { id: string; displayName: string } | null; closedAt: string | null; accepted: number; yieldPct: number | null; rejectionPct: number | null; plannedPerUnit: number | null; finalPerUnit: number | null; plannedTotal: number | null; finalTotal: number | null; abnormalLoss: number | null }>;
}
export const manufacturingOverview = () => apiFetch<ManufacturingOverview>(`${BASE}/overview`);

/** Set-up is due while an account mapping is missing or no cost category exists yet (a store that only ever filled
 * bottles has the accounts but no categories, so cutting, sewing and other costs had nothing to be booked under). */
export const needsManufacturingSetup = (s: { readiness: { ready: boolean }; costCategories: number; stages?: number }) => !s.readiness.ready || s.costCategories === 0 || s.stages === 0;

// ── ERP OS W5 P2: production stages (Cutting → Sewing → Finishing) ────────────────────────────────────────────────────
export interface ProductionStage { id: string; name: string; sortOrder: number; isActive: boolean }
export interface StageProgress {
  plannedUnits: number;
  deliveredUnits: number;
  notStarted: number;
  canMove: boolean;
  stages: Array<{ id: string; name: string; isActive: boolean; reached: number; atStage: number }>;
  /** Per size (ERP OS W5): each run line, counted from the moves that name it. */
  lines: Array<{ id: string; label: string; plannedUnits: number; deliveredUnits: number; notStarted: number; stages: Array<{ id: string; reached: number; atStage: number }> }>;
  bySize: boolean;
  wholeRunMoves: number;
  moves: Array<{ id: string; stageName: string; lineLabel: string | null; quantity: number; note: string | null; actorLabel: string | null; createdAt: string }>;
}
export const stageKeys = {
  list: () => ["manufacturing", "stages"] as const,
  progress: (orderId: string) => ["manufacturing", "stage-progress", orderId] as const,
};
export const listStages = () => apiFetch<{ stages: ProductionStage[] }>(`${BASE}/stages`);
export const createStage = (name: string) => apiFetch<ProductionStage>(`${BASE}/stages`, { method: "POST", body: { name } });
export const updateStage = (id: string, body: Partial<Pick<ProductionStage, "name" | "isActive" | "sortOrder">>) => apiFetch<ProductionStage>(`${BASE}/stages/${id}`, { method: "PATCH", body });
export const getStageProgress = (orderId: string) => apiFetch<StageProgress>(`${BASE}/production-orders/${orderId}/stages`);
export const moveToStage = (orderId: string, body: { stageId: string; quantity: number; note?: string | null; lineId?: string | null }) => apiFetch<StageProgress>(`${BASE}/production-orders/${orderId}/stages`, { method: "POST", body });

// ── ERP OS W5 P3: tailor / factory accounts (read-only; paying stays in payables) ──────────────────────────────────────
export interface ProducerSummary { producer: { id: string; code: string; displayName: string; phone: string | null }; openRuns: number; runs: number; piecesDue: number }
export interface ProducerAccount {
  producer: { id: string; code: string; displayName: string; phone: string | null };
  totals: { openRuns: number; piecesDue: number; delivered: number; accepted: number; rejected: number };
  materialsWithThem: Array<{ variantId: string; name: string; unit: string; quantity: number }>;
  /** null without costing access */
  work: { approved: number; notBilled: number; awaitingApproval: number } | null;
  runs: Array<{ id: string; number: string; status: ProductionOrderStatus; product: { id: string; name: string }; expectedDate: string | null; planned: number; delivered: number; accepted: number; rejected: number; rework: number }>;
}
export const producerKeys = { list: () => ["manufacturing", "producers"] as const, account: (id: string) => ["manufacturing", "producers", id] as const };
export const listProducers = () => apiFetch<{ producers: ProducerSummary[] }>(`${BASE}/producers`);
export const getProducerAccount = (id: string) => apiFetch<ProducerAccount>(`${BASE}/producers/${id}`);

// ── ERP OS W5 P4: made to order ───────────────────────────────────────────────────────────────────────────────────────
export interface OrderMakeStatus {
  lines: Array<{
    orderItemId: string;
    producible: boolean;
    demand: { id: string; productionOrderId: string; number: string; status: ProductionOrderStatus; ready: boolean } | null;
    openRuns: Array<{ id: string; number: string; status: ProductionOrderStatus; producer: string | null }>;
  }>;
}
export interface RunDemand { id: string; quantity: number; ready: boolean; createdAt: string; label: string; order: { id: string; number: string; customerName: string; status: string } | null }
export const demandKeys = { order: (orderId: string) => ["manufacturing", "make-status", orderId] as const, run: (runId: string) => ["manufacturing", "run-demands", runId] as const };
export const getOrderMakeStatus = (orderId: string) => apiFetch<OrderMakeStatus>(`${BASE}/orders/${orderId}/make-status`);
export const makeOrderItem = (orderId: string, itemId: string, productionOrderId: string | null) => apiFetch<{ demandId: string; productionOrderId: string }>(`${BASE}/orders/${orderId}/items/${itemId}/make`, { method: "POST", body: { productionOrderId } });
export const releaseDemand = (id: string, reason: string) => apiFetch<unknown>(`${BASE}/demands/${id}/release`, { method: "POST", body: { reason } });
export const getRunDemands = (runId: string) => apiFetch<{ demands: RunDemand[] }>(`${BASE}/production-orders/${runId}/demands`);
/** Production home › Made to order: every order line waiting on a run (ready ones first). */
export interface OpenDemand {
  id: string; quantity: number; ready: boolean; createdAt: string; product: string; label: string;
  order: { id: string; number: string; customerName: string; status: string };
  run: { id: string; number: string; status: ProductionOrderStatus; producer: string | null };
}
export const openDemandsKey = ["manufacturing", "open-demands"] as const;
export const getOpenDemands = () => apiFetch<{ demands: OpenDemand[]; ready: number }>(`${BASE}/demands`);
