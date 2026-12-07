/**
 * Courier check report (2026-12-08, with the Courier record card). Two questions, answered from stored data only — it
 * never calls Steadfast:
 *
 * 1. Waiting: which orders not yet handed to the courier have a Risky (or Watch) courier record — the same verdict as
 *    the order page (courierTrust: Steadfast's cross-shop record + this store's history with the phone).
 * 2. Accuracy: did it work? For booked parcels that finished, the phone's last check BEFORE booking (CourierScoreCheck)
 *    gave a level; how many of each level were delivered and how many refused. Only checks stored from 2026-12-08 count,
 *    so this fills up over time — it is never estimated backwards from today's score.
 */
import { PRE_SHIPMENT_STATUSES, courierTrust, type CourierTrustLevel, type DeliveryScore } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { deliveryScoresByCustomerId } from "../courier/courier-score.service";
import { getOrderRisk, MAX_ORDERS_PER_REQUEST } from "./order-risk.service";

/** Open orders looked at for "waiting" — newest first; a shop with more unbooked orders than this has other problems. */
const WAITING_SCAN = 300;
const LIST = 20;

export interface CourierTrustWaitingOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  total: number;
  createdAt: string;
  level: CourierTrustLevel;
  pct: number | null;
  reasons: string[];
}

export interface CourierTrustAccuracyRow {
  level: CourierTrustLevel;
  parcels: number;
  delivered: number;
  refused: number;
}

export interface CourierTrustReport {
  waiting: { scanned: number; risky: number; watch: number; unchecked: number; orders: CourierTrustWaitingOrder[] };
  accuracy: { days: number; since: string; rows: CourierTrustAccuracyRow[] };
}

interface AccuracyRow {
  status: string;
  successRate: number | null;
  deliveredCount: number | null;
  cancelledCount: number | null;
  totalParcels: number;
  fraudReports: number;
  doubtfulReports: boolean;
}

export async function getCourierTrustReport(days = 180): Promise<CourierTrustReport> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  // 1 — waiting: not booked yet, still before shipping.
  const open = await prisma.order.findMany({
    where: { deletedAt: null, courierBookedAt: null, status: { in: [...PRE_SHIPMENT_STATUSES] } },
    orderBy: { createdAt: "desc" },
    take: WAITING_SCAN,
    select: { id: true, orderNumber: true, customerName: true, customerPhone: true, total: true, createdAt: true, customerId: true },
  });
  const scores = await deliveryScoresByCustomerId(open.map((o) => o.customerId).filter((id): id is string => id !== null));
  const risk: Awaited<ReturnType<typeof getOrderRisk>> = {};
  for (let i = 0; i < open.length; i += MAX_ORDERS_PER_REQUEST) Object.assign(risk, await getOrderRisk(open.slice(i, i + MAX_ORDERS_PER_REQUEST).map((o) => o.id)));

  const rank: Record<CourierTrustLevel, number> = { RISKY: 0, WATCH: 1, NEW: 2, UNCHECKED: 3, SAFE: 4 };
  const judged = open.map((o) => {
    const score: DeliveryScore | null = o.customerId ? (scores.get(o.customerId) ?? null) : null;
    const t = courierTrust({ score, history: risk[o.id]?.history ?? null });
    return { o, t };
  });
  const waitingOrders = judged
    .filter(({ t }) => t.level === "RISKY" || t.level === "WATCH")
    .sort((a, b) => rank[a.t.level] - rank[b.t.level] || (a.t.pct ?? 100) - (b.t.pct ?? 100))
    .slice(0, LIST)
    .map(({ o, t }) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      customerName: o.customerName,
      customerPhone: o.customerPhone,
      total: Number(o.total),
      createdAt: o.createdAt.toISOString(),
      level: t.level,
      pct: t.pct,
      reasons: t.reasons,
    }));

  // 2 — accuracy: each finished booked parcel with the phone's latest check from before its booking.
  const rows = await prisma.$queryRaw<AccuracyRow[]>`
    SELECT o.status::text AS status, k."successRate", k."deliveredCount", k."cancelledCount", k."totalParcels", k."fraudReports", k."doubtfulReports"
    FROM "Order" o
    JOIN LATERAL (
      SELECT c.* FROM "CourierScoreCheck" c
      WHERE c.phone = right(regexp_replace(o."customerPhone", '[^0-9]', '', 'g'), 11) AND c."checkedAt" <= o."courierBookedAt"
      ORDER BY c."checkedAt" DESC LIMIT 1
    ) k ON true
    WHERE o."deletedAt" IS NULL AND o."courierBookedAt" >= ${since}
      AND o.status IN ('DELIVERED', 'PARTIALLY_DELIVERED', 'RETURNED', 'CANCELLED')
      AND NOT EXISTS (SELECT 1 FROM "ReturnRequest" rr WHERE rr."exchangeOrderId" = o.id)`;

  const byLevel = new Map<CourierTrustLevel, CourierTrustAccuracyRow>();
  for (const r of rows) {
    // The courier part only: the store's history at booking time is not kept, and today's would know the outcome.
    const { level } = courierTrust({
      score: {
        successRate: r.successRate,
        totalParcels: r.totalParcels,
        successParcels: r.deliveredCount,
        cancelledParcels: r.cancelledCount,
        fraudReports: r.fraudReports,
        doubtfulReports: r.doubtfulReports,
      },
    });
    const row = byLevel.get(level) ?? { level, parcels: 0, delivered: 0, refused: 0 };
    row.parcels += 1;
    if (r.status === "DELIVERED" || r.status === "PARTIALLY_DELIVERED") row.delivered += 1;
    else row.refused += 1;
    byLevel.set(level, row);
  }
  const order: CourierTrustLevel[] = ["SAFE", "WATCH", "RISKY", "NEW"];

  return {
    waiting: {
      scanned: open.length,
      risky: judged.filter(({ t }) => t.level === "RISKY").length,
      watch: judged.filter(({ t }) => t.level === "WATCH").length,
      unchecked: judged.filter(({ t }) => t.level === "UNCHECKED").length,
      orders: waitingOrders,
    },
    accuracy: { days, since: since.toISOString(), rows: order.flatMap((l) => (byLevel.has(l) ? [byLevel.get(l)!] : [])) },
  };
}
