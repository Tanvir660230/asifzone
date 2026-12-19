import type { AlternateCourierId } from "../../providers/capabilities";
import type { Request, Response } from "express";
import { asyncHandler } from "../../lib/async-handler";
import { AppError } from "../../lib/app-error";
import * as orderService from "./order.service";
import * as priceApproval from "../../domain/orders/price-approval.service";
import { prisma } from "../../config/prisma";
import { getOrderExceptionsBoard } from "./order-exceptions";
import { toCustomerOrder } from "./customer-order-view";
import * as doorCollection from "../../domain/payments/door-collection.service";
import { courierNotesForLabels, getCourierNoteView } from "../courier/courier-note";
import { initiatePendingPayment, refundOrderPayment, listRefundsForOrder } from "../payments/payment.service";
import { metaContextFromRequest } from "../../lib/meta/capi";
import { completeRefund, getOrderPaymentSummary, reclassifyPayment as reclassifyLedgerPayment, recordManualPayment, voidPayment as voidLedgerPayment } from "../../domain/payments/payment-ledger.service";
import {
  bookOrderWithSteadfast,
  bookOrderWithAlternate,
  alternatePlaceOptions,
  bookOrdersWithSteadfastBulk,
  bulkSyncCourierStatuses,
  checkDeliveryScoresBulk,
  getOrderByIdWithAutoSync,
  linkSteadfastConsignment,
  refreshSteadfastStatus,
  unlinkCourierBooking,
  courierScoresByPhones,
} from "../courier/courier.service";
import { can } from "../../domain/auth/authorization";
import { orderFillStatus } from "../../domain/stock/fill-status.service";

/** The Idempotency-Key header (PRICING_INVARIANTS §11): printable, bounded, or absent. */
export function idempotencyKeyOf(req: Request): string | null {
  const raw = req.get("Idempotency-Key");
  if (!raw) return null;
  const key = raw.trim();
  if (!/^[!-~]{8,128}$/.test(key)) throw AppError.badRequest("Idempotency-Key must be 8–128 printable characters");
  return key;
}

export const create = asyncHandler(async (req: Request, res: Response) => {
  // COD has no gateway step — the order is real (and collectable) the instant it's placed, exactly
  // as before. Every other payment method must NOT create an Order yet: initiatePendingPayment only
  // opens a PaymentSession (no Order, no stock touched) and the Order is materialized later, in
  // settlePaymentSession, only once the gateway confirms success — a failed/cancelled attempt never
  // produces an Order at all, only the Payment FAILED row that already serves as its payment log.
  // Captured here, from the shopper's own request, because it's the last point that has one — an
  // online payment's Order is only written later from a gateway callback/IPN/cron (lib/meta/).
  const metaContext = metaContextFromRequest(req);

  // Store balance is only ever the signed-in account's own (never a guest matched by phone).
  const creditCustomerId = req.body.useStoreCredit && req.customer ? req.customer.customerId : null;
  if (req.body.paymentMethod === "COD") {
    const order = await orderService.createOrder(req.body, req.customer?.customerId ?? null, {
      idempotencyKey: idempotencyKeyOf(req),
      metaContext,
      storeCreditCustomerId: creditCustomerId,
    });
    return res.status(201).json({ order: toCustomerOrder(order) });
  }

  const started = await initiatePendingPayment(req.body, req.customer?.customerId ?? null, req.ip, idempotencyKeyOf(req), metaContext);
  // Store balance covered the whole order: it is placed (and paid) without a gateway step.
  if ("order" in started) return res.status(201).json({ order: toCustomerOrder(started.order as never) });
  res.status(201).json({ gatewayUrl: started.gatewayUrl });
});

export const track = asyncHandler(async (req: Request, res: Response) => {
  const { orderNumber, phone } = req.body;
  res.json({ order: toCustomerOrder(await orderService.trackOrder(orderNumber, phone)) });
});

export const retryPayment = asyncHandler(async (req: Request, res: Response) => {
  const { gatewayUrl } = await orderService.retryPayment(req.params.orderNumber!, req.body.phone, req.ip);
  res.json({ gatewayUrl });
});

// --- admin ---

export const createManual = asyncHandler(async (req: Request, res: Response) => {
  const order = await orderService.createManualOrder(req.body, req.admin!.adminId, idempotencyKeyOf(req), req.admin!.permissions);
  res.status(201).json({ order });
});

export const createRefund = asyncHandler(async (req: Request, res: Response) => {
  const { summary, ...refund } = await refundOrderPayment(req.params.id!, req.body, req.admin!.adminId, idempotencyKeyOf(req));
  res.status(201).json({ refund, summary });
});

export const completeRefundRequest = asyncHandler(async (req: Request, res: Response) => {
  res.json(await completeRefund(req.params.id!, req.params.refundId!, req.body, req.admin!.adminId));
});

export const recordPayment = asyncHandler(async (req: Request, res: Response) => {
  res.status(201).json(await recordManualPayment(req.params.id!, req.body, req.admin!.adminId, idempotencyKeyOf(req)));
});

export const reclassifyPayment = asyncHandler(async (req: Request, res: Response) => {
  res.json({ payment: await reclassifyLedgerPayment(req.params.id!, req.params.paymentId!, req.body, req.admin!.adminId) });
});

export const voidPayment = asyncHandler(async (req: Request, res: Response) => {
  res.json({ payment: await voidLedgerPayment(req.params.id!, req.params.paymentId!, req.body, req.admin!.adminId) });
});

export const getPayment = asyncHandler(async (req: Request, res: Response) => {
  res.json({ payment: await getOrderPaymentSummary(req.params.id!) });
});

export const listRefunds = asyncHandler(async (req: Request, res: Response) => {
  res.json({ refunds: await listRefundsForOrder(req.params.id!) });
});

export const list = asyncHandler(async (req: Request, res: Response) => {
  res.json(await orderService.listOrders(req.query as never));
});

export const getOne = asyncHandler(async (req: Request, res: Response) => {
  const order = await getOrderByIdWithAutoSync(req.params.id!);
  const courierNotes = await courierNotesForLabels([order]);
  res.json({ order: { ...order, ...(await orderService.getAdminOrderContext(order)), courierNoteForLabel: courierNotes.get(order.id) ?? null } });
});

export const bulkGet = asyncHandler(async (req: Request, res: Response) => {
  const orders = await orderService.getOrdersByIds(req.body.ids);
  const courierNotes = await courierNotesForLabels(orders);
  res.json({ orders: orders.map((order) => ({ ...order, courierNoteForLabel: courierNotes.get(order.id) ?? null })) });
});

export const byPhone = asyncHandler(async (req: Request, res: Response) => {
  res.json({ orders: await orderService.getOrdersByPhones(req.body.phones, req.body.sinceDays) });
});

/** DR-5: a move to Cancelled also needs orders.cancel (the route already required orders.manage). */
function assertMayCancel(req: Request, status: unknown) {
  if (status === "CANCELLED" && !can(req.admin!, "orders.cancel")) throw AppError.forbidden("You don't have permission to cancel orders");
}

export const updateStatus = asyncHandler(async (req: Request, res: Response) => {
  assertMayCancel(req, req.body.status);
  res.json({ order: await orderService.updateOrderStatus(req.params.id!, req.body, req.admin!.adminId) });
});

export const updateDetails = asyncHandler(async (req: Request, res: Response) => {
  res.json({ order: await orderService.updateOrderDetails(req.params.id!, req.body, req.admin!.adminId) });
});

export const courierUpdateDone = asyncHandler(async (req: Request, res: Response) => {
  res.json({ order: await orderService.markCourierUpdateDone(req.params.id!, req.admin!.adminId) });
});

export const getCourierNote = asyncHandler(async (req: Request, res: Response) => {
  const view = await getCourierNoteView(req.params.id!);
  if (!view) throw AppError.notFound("Order not found");
  res.json(view);
});

export const hold = asyncHandler(async (req: Request, res: Response) => {
  res.json({ order: await orderService.holdOrderForFollowUp(req.params.id!, req.body, req.admin!.adminId) });
});

export const clearHold = asyncHandler(async (req: Request, res: Response) => {
  res.json({ order: await orderService.clearOrderHold(req.params.id!, req.admin!.adminId) });
});

export const adjustPrice = asyncHandler(async (req: Request, res: Response) => {
  const id = req.params.id!;
  const current = await prisma.order.findUnique({ where: { id }, select: { subtotal: true, priceAdjustment: true } });
  // ERP OS W4: a cut past the owner's limit by someone without orders.approve_price_cut waits for approval (202); the
  // order is unchanged. The usual checks run first (booked, paid, finished orders refuse either way).
  if (current && (await priceApproval.cutNeedsApproval({ requestedAdjustment: req.body.priceAdjustment, previousAdjustment: Number(current.priceAdjustment), subtotal: Number(current.subtotal), permissions: req.admin!.permissions }))) {
    const order = await orderService.adjustOrderPrice(id, req.body, req.admin!.adminId, { checkOnly: true });
    const pendingApproval = await priceApproval.requestPriceCut(id, req.body.priceAdjustment, req.body.note ?? null, req.admin!.adminId);
    res.status(202).json({ order, pendingApproval });
    return;
  }
  res.json({ order: await orderService.adjustOrderPrice(id, req.body, req.admin!.adminId) });
});

export const reconcilePartialDelivery = asyncHandler(async (req: Request, res: Response) => {
  res.json({ order: await orderService.reconcilePartialDelivery(req.params.id!, req.body, req.admin!.adminId) });
});

export const doorShortfalls = asyncHandler(async (_req: Request, res: Response) => {
  res.json({ items: await doorCollection.doorShortfalls() });
});

export const decideDoorShortfall = asyncHandler(async (req: Request, res: Response) => {
  await doorCollection.decideDoorShortfall(req.params.id!, req.body, req.admin!);
  res.json({ order: await orderService.getOrderById(req.params.id!) });
});

/** Attar lines on the shelf: filled and ready, partly filled, or awaiting filling (inventory recovery phase 3). */
export const fillStatus = asyncHandler(async (req: Request, res: Response) => {
  res.json(await orderFillStatus(req.params.id!));
});

export const receiveReturnedParcel = asyncHandler(async (req: Request, res: Response) => {
  res.json({ order: await orderService.receiveReturnedParcel(req.params.id!, req.admin!.adminId, req.body) });
});

export const remove = asyncHandler(async (req: Request, res: Response) => {
  res.json({ order: await orderService.deleteOrder(req.params.id!, req.admin!.adminId) });
});

export const restore = asyncHandler(async (req: Request, res: Response) => {
  res.json({ order: await orderService.restoreOrder(req.params.id!, req.admin!.adminId) });
});

export const permanentlyRemove = asyncHandler(async (req: Request, res: Response) => {
  await orderService.permanentlyDeleteOrder(req.params.id!);
  res.status(204).send();
});

export const stats = asyncHandler(async (_req: Request, res: Response) => {
  res.json(await orderService.getOrderStats());
});

export const exceptions = asyncHandler(async (_req: Request, res: Response) => {
  res.json(await getOrderExceptionsBoard());
});

export const exportCsv = asyncHandler(async (req: Request, res: Response) => {
  const csv = await orderService.exportOrdersCsv(req.query as never);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="orders-${Date.now()}.csv"`);
  res.send(csv);
});

export const bulkStatus = asyncHandler(async (req: Request, res: Response) => {
  assertMayCancel(req, req.body.status);
  res.json(await orderService.bulkUpdateOrderStatus(req.body.ids, req.body.status, req.admin!.adminId, req.body.note));
});

export const bulkDelete = asyncHandler(async (req: Request, res: Response) => {
  res.json(await orderService.bulkDeleteOrders(req.body.ids, req.admin!.adminId));
});

export const bulkRestore = asyncHandler(async (req: Request, res: Response) => {
  res.json(await orderService.bulkRestoreOrders(req.body.ids, req.admin!.adminId));
});

export const bulkPermanentDelete = asyncHandler(async (req: Request, res: Response) => {
  res.json(await orderService.bulkPermanentlyDeleteOrders(req.body.ids));
});

export const bookCourier = asyncHandler(async (req: Request, res: Response) => {
  res.json({ order: await bookOrderWithSteadfast(req.params.id!) });
});

/** Pathao / RedX (ERP redesign 2026-12-17): the courier's own place lists for this order, best matches first. */
/** The courier named in the address: Pathao or RedX only (a plain `:courier` param, so the route list reads as one path). */
function alternateCourierParam(req: Request): AlternateCourierId {
  const c = req.params.courier;
  if (c !== "pathao" && c !== "redx") throw AppError.notFound("Unknown courier");
  return c;
}

export const alternateCourierPlaces = asyncHandler(async (req: Request, res: Response) => {
  const num = (v: unknown) => (typeof v === "string" && /^\d+$/.test(v) ? Number(v) : undefined);
  res.json(await alternatePlaceOptions(req.params.id!, alternateCourierParam(req), { cityId: num(req.query.cityId), zoneId: num(req.query.zoneId) }));
});

export const bookAlternateCourier = asyncHandler(async (req: Request, res: Response) => {
  res.json({ order: await bookOrderWithAlternate(req.params.id!, alternateCourierParam(req), req.body) });
});

export const bulkBookCourier = asyncHandler(async (req: Request, res: Response) => {
  res.json(await bookOrdersWithSteadfastBulk(req.body.ids));
});

export const bulkSyncCourier = asyncHandler(async (req: Request, res: Response) => {
  res.json(await bulkSyncCourierStatuses(req.body.ids));
});

export const bulkCheckDeliveryScore = asyncHandler(async (req: Request, res: Response) => {
  res.json(await checkDeliveryScoresBulk(req.body.ids));
});

/** The Tahafi chat app's courier check (service key): Steadfast scores by phone. */
export const courierScoreByPhone = asyncHandler(async (req: Request, res: Response) => {
  res.json({ scores: await courierScoresByPhones(req.body.phones, req.body.maxAgeDays) });
});

export const refreshCourier = asyncHandler(async (req: Request, res: Response) => {
  res.json({ order: await refreshSteadfastStatus(req.params.id!) });
});

export const linkCourier = asyncHandler(async (req: Request, res: Response) => {
  res.json({ order: await linkSteadfastConsignment(req.params.id!, req.body) });
});

export const unlinkCourier = asyncHandler(async (req: Request, res: Response) => {
  res.json({ order: await unlinkCourierBooking(req.params.id!) });
});
