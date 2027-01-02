import { randomUUID } from "node:crypto";
import {
  formatDateTime,
  formatMoney,
  describeRefusedTransition,
  formatVariantLabel,
  formatVariantSuffix,
  getOrderTransition,
  allocateProportionally,
  computeOrderTotals,
  fromMajor,
  isAvailable,
  maxSellableQuantity,
  withMarkedSoldOut,
  resolveZone,
  toMajor,
  type Quote,
  orderStatusEnum,
  PRE_SHIPMENT_STATUSES,
  MONEY_HELD_PAYMENT_STATUSES,
  ORDER_QUEUE_FILTERS,
  ORDER_QUEUE_IDS,
  PRICE_ADJUSTMENT_LOCKED_STATUSES,
  type OrderQueueId,
  type OrderTransitionRule,
  clampNonNegative,
  subtract,
  transitionNeedsReason,
  transitionReasonMissing, sellsPastShelf, checkoutDistrict, readBdAddress, businessDayStartUtc, searchTextForms, shiftDay } from "@clothing-brand/shared";
import { missingNewOrderParts, NEW_ORDER_PART_ASKED, priceCutNeedsApproval, readAlertNumbers, readNewOrderForm, type PriceCutPolicy } from "@clothing-brand/shared";
import { ownTagsOfCustomers, ownTagsOfOrders } from "../own-tags/own-tags.service";
import { checkNewOrderFields, getOwnFields, invoiceFieldsOf, orderOwnFieldWhere, ownFieldsOf, saveOwnFieldValues } from "../own-fields/own-fields.service";
import { APPROVE_PRICE_CUT, getApprovalPolicy, requestPriceCut } from "../../domain/orders/price-approval.service";
import type {
  CheckoutInput,
  AdminCreateOrderInput,
  OrderListQuery,
  OrderListItemSummary,
  DeliveryScore,
  OrderItemLiveInfo,
  OrderStatus,
  PaymentStatus,
  UpdateOrderStatusInput,
  UpdateOrderDetailsInput,
  HoldOrderInput,
  AdjustOrderPriceInput,
  ReconcilePartialDeliveryInput,
  BulkOrderStatusResult,
  ConfirmationPolicy,
} from "@clothing-brand/shared";
import { Prisma } from "@prisma/client";
import { prisma, type AppTransactionClient, type Db } from "../../config/prisma";
import { opsEventOrderIds } from "../analytics/ops-pulse.service";
import { automationIntents } from "../automation/automation.intents";
import { confirmedPurchaseIntents, isConfirmation, sendsPurchaseWhenPlaced } from "../../lib/meta/confirmed-purchase";
import { exceptionOrderIds } from "./order-exceptions";
import { endHoldInTx, holdTransitionEffect } from "./order-hold.service";
import { convertLeadsForOrder, markLeadOrderedByStaff } from "../checkout-leads/checkout-lead.service";
import { captureLineSnapshots, lineSnapshotData } from "../../domain/orders/line-snapshots";
import { redis } from "../../config/redis";
import { namespace } from "../../config/installation";
import { AppError } from "../../lib/app-error";
import { generateOrderNumber } from "../../lib/order-number";
import { paginate } from "../../lib/paginate";
import { orderSearchOr } from "../../lib/contact-search";
import { notify } from "../../lib/notify";
import type { CustomerTouchpoint } from "../../lib/order-sms";
import { recordOutboxEvents, type OutboxIntent } from "../../domain/outbox/outbox";
import { recordAttribution } from "../../lib/ad-signals/attribution";
import { deliveredSignalIntents } from "../../lib/ad-signals/intents";
import { incrementCouponUsage } from "../coupons/coupon.service";
import { flashUnitsSold, priceProductsForDisplay, quoteCart, toQuoteDto, type PricedQuote, type PriceableProduct } from "../../domain/pricing/pricing.service";
import { LEGACY_ZONE_KEYS, loadShippingZones } from "../../domain/pricing/pricing-config";
import { getSettings } from "../settings/settings.service";
import { courierCheckPoints, deliveryScoresByCustomerId } from "../courier/courier-score.service";
import { mergeExpectation } from "../courier/courier-bridge.service";
import { awardDeliveryPoints, findOrCreateGuestCustomer, checkAndUpdateDeliveryScore, loyaltyBase, reverseDeliveryPoints } from "../customers/customer.service";
import { isUnclaimedPlaceholder } from "../customers/customer-identity";
import { clearCart } from "../cart/cart.service";
import { startPaymentSession } from "../payments/payment.service";
import { csvCell } from "../../lib/csv";
import { countedSince, offsetCountedInTx } from "../parcel-scans/counted-since";
import { afterAdjustment, notifyReplenished, notifyStockMoved, recordReturnDecision, recordSale, releaseOrderLines, reReserveOrderLines, writeOffParcelUnits } from "../inventory/inventory.service";
import { applyCapacity, fillCapacity, fillShortfall, fillToOrderFloors } from "../../domain/stock/fill-capacity.service";
import { computeMetrics } from "../../domain/metrics/metrics.service";
import {
  REFUND_QUEUE_WHERE,
  RETURNED_REFUND_DUE_WHERE,
  getOrderPaymentSummary,
  recordCodCollection,
  recordGatewaySettlement,
  recordMarkedPaid,
  payWithStoreCredit,
  refreshPaymentStatus,
  settleCourierCollected,
  settleReservedStoreCredit,
  summarizeOrderPayments,
} from "../../domain/payments/payment-ledger.service";
import type { MetaRequestContext } from "../../lib/meta/capi";
import { getCurrency, getTimezone } from "../../domain/config/commerce-settings";
import { confirmQueueOrderBy, confirmQueueWhere, escalatedWhere, getConfirmationPolicy } from "./confirmation-queues";
import { holdAttemptData, phoneChangedConfirmationData } from "./confirmation.service";
import { DEFAULT_PARCEL_POLICY, parcelQueueOrderBy, parcelQueueWhere, type ParcelPolicy } from "./parcel-queues";
import { isOrderFinished, orderFinishedWhere, orderInProgressWhere } from "./order-history";
import { valueItemReturn } from "./order-adjustments.service";
import { orderSourcesOrNothing } from "./order-source";
import { captureError } from "../../lib/observability/error-capture";
import { settleShopCashSale, type ShopCashResult } from "../../domain/finance/shop-cash-sale.service";
import { getProviders } from "../../providers/registry";

export const orderInclude = {
  items: true,
  statusHistory: { orderBy: { createdAt: "asc" as const }, include: { changedByAdmin: { select: { name: true } } } },
};
const include = orderInclude;

/** Order-level pricing facts snapshotted onto an Order (PRICING_INVARIANTS §8). Plain JSON (major units) so a gateway
 * checkout can carry it through PaymentSession.checkoutPayload unchanged. New fields are optional because payloads
 * written before Phase 2 may still settle. */
export interface OrderPricingSnapshot {
  subtotal: number;
  discount: number;
  couponId: string | null;
  couponFreeShipping: boolean;
  bundleId: string | null;
  bundleDiscount: number;
  shippingFee: number;
  total: number;
  pricingVersion?: number;
  flashDiscount?: number;
  couponDiscount?: number;
  shippingWaived?: boolean;
  shippingZoneKey?: string | null;
  taxMode?: "INCLUSIVE" | "EXCLUSIVE";
  taxRate?: number;
  shippingTaxRate?: number;
  taxableAmount?: number;
  taxAmount?: number;
  shippingTaxAmount?: number;
  /** Staff price adjustment set when the order was entered (createManualOrder); 0 / absent otherwise. */
  priceAdjustment?: number;
}

/** One order line = one unit price. A cart line that is partly flash-priced (D4) becomes two snapshots. */
export interface OrderItemSnapshot {
  variantId: string;
  productNameSnapshot: string;
  skuSnapshot: string;
  sizeSnapshot: string;
  colorSnapshot: string;
  priceSnapshot: number;
  quantity: number;
  listPriceSnapshot?: number | null;
  flashSaleId?: string | null;
  flashSaleItemId?: string | null;
  bundleDiscountAllocated?: number | null;
  couponDiscountAllocated?: number | null;
  /** Product.freeDelivery when priced (absent on gateway payloads written before it existed → NULL). */
  freeDeliverySnapshot?: boolean | null;
}

export interface DerivedOrderPricing extends OrderPricingSnapshot {
  customerId: string;
  quote: Quote;
  quoteToken: string;
  itemSnapshots: OrderItemSnapshot[];
  /** Raw catalog rows (names, thresholds) for post-commit alerts. */
  rows: PricedQuote["rows"];
}

/** Flattens a quote into the order's line snapshots: one per price segment, with the line's bundle/coupon allocation
 * split across its segments in proportion to their amounts (sums exactly). */
export function toItemSnapshots(quote: Quote): OrderItemSnapshot[] {
  return quote.lines.flatMap((line) => {
    const bundleParts = allocateProportionally(line.bundleDiscount, line.segments.map((s) => s.total.amount));
    const couponParts = allocateProportionally(line.couponDiscount, line.segments.map((s) => s.total.amount));
    return line.segments.map((seg, i) => ({
      variantId: line.variantId,
      productNameSnapshot: line.productName,
      skuSnapshot: line.sku,
      sizeSnapshot: line.size,
      colorSnapshot: line.color,
      priceSnapshot: toMajor(seg.unitPrice),
      quantity: seg.quantity,
      listPriceSnapshot: toMajor(seg.listUnitPrice),
      flashSaleId: seg.flash?.flashSaleId ?? null,
      flashSaleItemId: seg.flash?.flashSaleItemId ?? null,
      bundleDiscountAllocated: toMajor(bundleParts[i]!),
      couponDiscountAllocated: toMajor(couponParts[i]!),
      freeDeliverySnapshot: line.freeDelivery,
    }));
  });
}

/** Orders from one phone within this window that make a burst worth a bell alert (2026-11-28: 40 in 80 s went unnoticed
 * among the per-order "New order" notifications until a shopper complained). */
export const ORDER_BURST_WINDOW_MS = 10 * 60 * 1000;
export const ORDER_BURST_COUNT = 3;

/** Fire-and-forget: the third order from the same phone inside the window raises one alert (not one per order after). */
function warnOnOrderBurst(phone: string, orderId: string): void {
  prisma.order
    .count({ where: { customerPhone: phone, deletedAt: null, createdAt: { gte: new Date(Date.now() - ORDER_BURST_WINDOW_MS) } } })
    .then((n) => {
      if (n !== ORDER_BURST_COUNT) return;
      notify({
        type: "system.notice",
        title: `${n} orders from ${phone} in 10 minutes`,
        body: "Possible duplicate orders — check before confirming or booking. Many at once can mean a checkout problem.",
        link: `/admin/orders/${orderId}`,
      });
    })
    .catch((err) => captureError(err, { msg: "[orders] burst check failed:" }));
}

/** District and thana are optional on the storefront: fill the district (and its division) from the address text when
 * none was picked, so the order, its delivery charge and the courier address carry it. An empty thana is filled from the
 * address too, but only when the reader is sure (one district's thana — a name several districts share is left for the
 * confirmation call, readBdAddress). A picked thana is never changed. */
function withCheckoutDistrict(input: CheckoutInput): CheckoutInput {
  const place = checkoutDistrict(input);
  const withDistrict = input.shippingDistrict || place.unknown ? input : { ...input, shippingDistrict: place.district, shippingDivision: place.division as CheckoutInput["shippingDivision"] };
  if (withDistrict.shippingArea?.trim()) return withDistrict;
  const read = readBdAddress({ addressLine: input.shippingAddressLine, district: withDistrict.shippingDistrict });
  return read.area && read.areaFrom === "address" ? { ...withDistrict, shippingArea: read.area } : withDistrict;
}

/** Refuses an order whose quote can't be placed, with the same messages checkout has always used. */
function assertOrderable(quote: Quote, input: CheckoutInput, rows: PricedQuote["rows"]) {
  for (const w of quote.warnings) {
    if (w.code === "UNKNOWN_ITEM") throw AppError.badRequest(w.message);
    if (w.code === "UNAVAILABLE") throw AppError.badRequest(w.message);
    if (w.code === "INSUFFICIENT_STOCK") {
      const row = rows.get(w.variantId);
      throw AppError.conflict(`Not enough stock for ${row?.product.name ?? "an item"}${row ? formatVariantSuffix(row.size, row.color) : ""}`);
    }
  }
  if (input.couponCode) {
    const rejected = quote.rejectedPromotions.find((r) => r.kind === "COUPON");
    if (rejected) throw AppError.badRequest(rejected.message);
  }
  if (!quote.shipping.resolved) {
    throw AppError.badRequest(quote.shipping.reason === "NO_ZONE" ? "We can't deliver to this address yet" : "A delivery address is required");
  }
}

/** Everything about a checkout that can be computed without writing anything — ONE call to the canonical pricing
 * service (docs/PRICING_INVARIANTS.md), plus payment-method availability. Shared by createOrder and the storefront
 * gateway flow (payment.service.ts initiatePendingPayment prices the gateway session with it). Never writes stock.
 *
 * `input.quoteToken` (the quote the customer was shown): when present and no longer matching the server's price, the
 * order is refused with 409 QUOTE_CHANGED carrying the fresh quote — a stale price is never charged. */
export async function deriveOrderPricing(input: CheckoutInput, customerId: string | null, db: Db = prisma): Promise<DerivedOrderPricing> {
  input = withCheckoutDistrict(input);
  // A guest (no session cookie) still gets tied to a real Customer row, matched by email/phone —
  // see findOrCreateGuestCustomer for why (repeat-guest recognition, and a base to merge into once
  // they register/log in).
  if (!customerId) {
    customerId = await findOrCreateGuestCustomer(input.customerName, input.customerEmail ?? null, input.customerPhone);
  }

  const settings = await getSettings();
  if (input.paymentMethod === "COD" && !settings.codEnabled) {
    throw AppError.badRequest("Cash on Delivery is currently unavailable — please pay online instead");
  }
  if (input.paymentMethod === "SSLCOMMERZ" && !settings.onlinePaymentEnabled) {
    throw AppError.badRequest("Online payment is currently unavailable — please choose Cash on Delivery instead");
  }
  if (input.paymentMethod === "EPS_PG" && !settings.epsPaymentEnabled) {
    throw AppError.badRequest("Online payment is currently unavailable — please choose Cash on Delivery instead");
  }

  const priced = await quoteCart(
    {
      items: input.items,
      couponCode: input.couponCode ?? null,
      // District is optional on the storefront: none picked or written in the address means the default zone.
      address: input.shippingDistrict ? { district: input.shippingDistrict, division: input.shippingDivision } : { unknownUsesDefault: true, zoneKey: input.shippingZoneKey ?? null },
      customerId,
    },
    db,
  );
  const { quote } = priced;
  assertOrderable(quote, input, priced.rows);
  if (input.quoteToken && input.quoteToken !== priced.token) {
    throw new AppError(409, "Prices in your cart have changed — please review the updated total", { code: "QUOTE_CHANGED", quote: toQuoteDto(priced) });
  }

  const shipping = quote.shipping.resolved ? quote.shipping : null;
  return {
    customerId,
    quote,
    quoteToken: priced.token,
    rows: priced.rows,
    itemSnapshots: toItemSnapshots(quote),
    subtotal: toMajor(quote.subtotal),
    discount: toMajor(quote.discount),
    couponId: quote.coupon?.id ?? null,
    couponFreeShipping: quote.coupon?.freeShipping ?? false,
    bundleId: quote.bundle?.bundleId ?? null,
    bundleDiscount: toMajor(quote.bundleDiscount),
    shippingFee: shipping ? toMajor(shipping.fee) : 0,
    total: toMajor(quote.total),
    pricingVersion: quote.pricingVersion,
    flashDiscount: toMajor(quote.flashDiscount),
    couponDiscount: toMajor(quote.couponDiscount),
    shippingWaived: shipping?.waived ?? false,
    shippingZoneKey: shipping?.zoneKey ?? null,
    taxMode: quote.tax.mode,
    taxRate: quote.tax.ratePct,
    shippingTaxRate: quote.tax.shipping.ratePct,
    taxableAmount: toMajor(quote.tax.taxableAmount),
    taxAmount: toMajor(quote.tax.taxAmount),
    shippingTaxAmount: toMajor(quote.tax.shipping.taxAmount),
  };
}

/** D4 at commit time: flash-priced units are re-checked under a row lock on each flash-sale item, so two concurrent
 * checkouts can never both take the last flash unit. A shortfall means the price the customer saw no longer holds. */
export async function claimFlashUnits(tx: Prisma.TransactionClient, snapshots: OrderItemSnapshot[]) {
  const claims = new Map<string, number>();
  for (const s of snapshots) if (s.flashSaleItemId) claims.set(s.flashSaleItemId, (claims.get(s.flashSaleItemId) ?? 0) + s.quantity);
  if (!claims.size) return;
  const ids = [...claims.keys()];
  const locked = await tx.$queryRaw<Array<{ id: string; stockLimit: number | null }>>`
    SELECT id, "stockLimit" FROM "FlashSaleItem" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE
  `;
  const sold = await flashUnitsSold(ids, tx);
  for (const item of locked) {
    if (item.stockLimit === null) continue;
    // `sold` already includes this order's own lines (inserted above in the same transaction).
    if ((sold.get(item.id) ?? 0) > item.stockLimit) {
      throw new AppError(409, "The flash-sale price for an item in your cart has just sold out — please review the updated total", { code: "QUOTE_CHANGED" });
    }
  }
}

/** Inserts the actual Order row (+ items/statusHistory/StockMovement, coupon-usage increment) and
 * fires the post-commit side effects (admin notification, customer SMS, cart-mirror clear,
 * low-stock alerts) — the one place that writes an Order at all. `init` picks the row's starting
 * status: PENDING for a checkout that hasn't been paid yet (COD, admin-entered), or CONFIRMED for a
 * storefront digital payment materializing its order only now that the gateway has confirmed success
 * (see payment.service.ts's settlePaymentSession). The payment status is never set here: the order
 * starts UNPAID and the payment ledger derives it from the settlement recorded in this same
 * transaction (`gatewaySettlement`, or an admin's `markPaidByAdminId`) — docs/PAYMENT_LEDGER.md.
 *
 * Every price comes from `pricing` (the canonical quote, or — for a settling gateway payment — the snapshot of the quote
 * the customer paid). Nothing here computes a price.
 *
 * `allowOversell`, set only by that settlement path, governs what happens if stock (or the flash-sale limit) ran out while
 * the customer was on the gateway page: since money has already changed hands, the order is still created with the
 * price that was paid, and stock may go below zero with an admin alert instead of the 409 a pre-payment checkout gets. */
export async function insertOrderRecord(
  input: CheckoutInput,
  pricing: OrderPricingSnapshot & { customerId: string | null; itemSnapshots?: OrderItemSnapshot[]; rows?: PricedQuote["rows"] },
  init: { status: OrderStatus },
  opts: {
    changedByAdminId?: string;
    statusNote?: string;
    customerSmsTouchpoint?: CustomerTouchpoint;
    allowOversell?: boolean;
    // Locked-in item snapshots from checkout-initiation time (payment.service.ts's initiatePendingPayment) — the lines
    // exactly as the customer was quoted and charged.
    itemSnapshots?: OrderItemSnapshot[];
    idempotencyKey?: string | null;
    // Set only by the two storefront paths (COD checkout, settled gateway payment) — its presence is
    // what marks this as a website conversion to report to Meta. An admin-entered phone/Facebook
    // order never passes it: that sale didn't happen on the website.
    metaContext?: MetaRequestContext;
    // The verified gateway payment that pays for this order (a settling pre-order session) — recorded in the ledger in
    // the same transaction, so the order is never PAID without its Payment row.
    gatewaySettlement?: {
      paymentSessionId: string;
      provider: "SSLCOMMERZ" | "EPS_PG";
      amount: number;
      verifiedAmount: number;
      providerTransactionId: string;
      rawResponse?: unknown;
    };
    // An admin-entered order the staff member ticked "paid" on — a MANUAL settlement in the same transaction.
    markPaidByAdminId?: string;
    // Pay from this customer's store balance in the order's own transaction (docs/ORDER_ADJUSTMENTS.md §6): the signed-in
    // account at checkout, or the customer staff selected. Only ever the order's own customer.
    storeCreditCustomerId?: string | null;
    // A gateway checkout that reserved store balance: the reservation becomes this order's STORE_CREDIT payment.
    reservedStoreCredit?: { paymentSessionId: string; customerId: string };
    // Fully paid when written (store balance covered it): move it straight to CONFIRMED, like a settled gateway order.
    confirmWhenPaid?: boolean;
    // D24: staff entered a phone order and confirmed it on that call — CONFIRMED in the insert's own transaction.
    confirmByAdminId?: string;
  } = {},
) {
  const snapshots = opts.itemSnapshots ?? pricing.itemSnapshots ?? [];
  if (!snapshots.length) throw AppError.badRequest("Cart is empty");
  const oversoldItems: { name: string; size: string; color: string }[] = [];
  let stockAfter = new Map<string, number>();
  let fillMoved: string[] = [];
  const untracked = new Set([...(pricing.rows?.values() ?? [])].filter((r) => !r.product.trackInventory).map((r) => r.id));
  const currency = await getCurrency();

  const order = await prisma.$transaction(async (tx) => {
    // Phase 6: cost and attribution as the catalog stands when the line is written (docs/history/PHASE_6_AUDIT.md). Phase 4B: a
    // costed variant's line takes the moving average at its stock exit below (recordSale), in this same transaction.
    const lineSnapshots = await captureLineSnapshots(tx, snapshots.map((s) => s.variantId), currency);
    const created = await tx.order.create({
      data: {
        orderNumber: generateOrderNumber(),
        customerId: pricing.customerId,
        sessionId: input.sessionId ?? null,
        idempotencyKey: opts.idempotencyKey ?? null,
        paymentMethod: input.paymentMethod,
        customerName: input.customerName,
        customerEmail: input.customerEmail ?? null,
        customerPhone: input.customerPhone,
        altPhone: input.altPhone && input.altPhone !== input.customerPhone ? input.altPhone : null,
        shippingDivision: input.shippingDivision,
        shippingDistrict: input.shippingDistrict,
        shippingArea: input.shippingArea,
        shippingAddressLine: input.shippingAddressLine,
        // The size finder snapshot (landing pages): kept only when it describes a size actually on the order.
        ...(input.sizeAssist && input.items.length === 1 ? { sizeAssist: input.sizeAssist as Prisma.InputJsonValue } : {}),
        notes: input.notes ?? null,
        subtotal: pricing.subtotal,
        discount: pricing.discount,
        shippingFee: pricing.shippingFee,
        total: pricing.total,
        couponId: pricing.couponId,
        bundleId: pricing.bundleId,
        bundleDiscount: pricing.bundleDiscount,
        // Phase 2 snapshot (absent on a gateway payload written before Phase 2 → NULL = unknown).
        pricingVersion: pricing.pricingVersion ?? null,
        flashDiscount: pricing.flashDiscount ?? null,
        couponDiscount: pricing.couponDiscount ?? null,
        shippingWaived: pricing.shippingWaived ?? null,
        shippingZoneKey: pricing.shippingZoneKey ?? null,
        taxMode: pricing.taxMode ?? null,
        taxRate: pricing.taxRate ?? null,
        shippingTaxRate: pricing.shippingTaxRate ?? null,
        taxableAmount: pricing.taxableAmount ?? null,
        taxAmount: pricing.taxAmount ?? null,
        shippingTaxAmount: pricing.shippingTaxAmount ?? null,
        priceAdjustment: pricing.priceAdjustment ?? 0,
        status: init.status,
        items: {
          create: snapshots.map((s) => ({
            variantId: s.variantId,
            productNameSnapshot: s.productNameSnapshot,
            skuSnapshot: s.skuSnapshot,
            sizeSnapshot: s.sizeSnapshot,
            colorSnapshot: s.colorSnapshot,
            priceSnapshot: s.priceSnapshot,
            quantity: s.quantity,
            listPriceSnapshot: s.listPriceSnapshot ?? null,
            flashSaleId: s.flashSaleId ?? null,
            flashSaleItemId: s.flashSaleItemId ?? null,
            bundleDiscountAllocated: s.bundleDiscountAllocated ?? null,
            couponDiscountAllocated: s.couponDiscountAllocated ?? null,
            freeDeliverySnapshot: s.freeDeliverySnapshot ?? null,
            ...lineSnapshotData(lineSnapshots, s.variantId),
          })),
        },
        statusHistory: {
          create: {
            status: init.status,
            changedByAdminId: opts.changedByAdminId ?? null,
            note: opts.statusNote ?? null,
          },
        },
      },
      include,
    });

    // D4: flash-priced units claimed under a lock (a paid settlement keeps the price it paid).
    if (!opts.allowOversell) await claimFlashUnits(tx, snapshots);

    // Stock: one sale per variant (a split line's segments add up). A short line aborts the whole order with a 409 —
    // unless payment already succeeded (allowOversell). Untracked products (D5) never block on stock.
    const perVariant = new Map<string, number>();
    for (const s of snapshots) perVariant.set(s.variantId, (perVariant.get(s.variantId) ?? 0) + s.quantity);
    // Fill to order (docs/STOCK_HUB.md §3): such a line may take stock below zero, by what its recipe can still make —
    // decided under the materials' locks, taken here before any decrement so two orders for the last shared bottle
    // serialize. Only when the order holds a fill-to-order variant.
    const filling = [...perVariant].filter(([variantId]) => {
      const row = pricing.rows?.get(variantId);
      return row !== undefined && sellsPastShelf(row.product) && !untracked.has(variantId);
    });
    // The cart's other variants are locked in the same statement: one id order for every lock this order takes.
    const fill = filling.length ? await fillToOrderFloors(tx, filling.map(([variantId, quantity]) => ({ variantId, quantity })), [...perVariant.keys()]) : null;
    if (fill) fillMoved = [...fill.materialIds, ...fill.floors.keys()];
    // Lines that together need more of a shared material than is left (each passed the quote on its own): say how many
    // more can be made instead of the generic "stock changed" — same 409, so the cart shows it like any other.
    if (fill && !opts.allowOversell) {
      const short = fillShortfall(
        fill,
        filling.map(([variantId, quantity]) => {
          const s = snapshots.find((x) => x.variantId === variantId);
          return { variantId, quantity, label: s ? `${s.productNameSnapshot}${formatVariantSuffix(s.sizeSnapshot, s.colorSnapshot)}` : "of this item" };
        }),
      );
      if (short) throw short;
    }
    const sale = await recordSale(
      tx,
      created.id,
      [...perVariant].map(([variantId, quantity]) => ({ variantId, quantity, orderItemIds: created.items.filter((i) => i.variantId === variantId).map((i) => i.id) })),
      { allowOversell: opts.allowOversell, untrackedVariantIds: untracked, floors: fill?.floors },
    );
    stockAfter = sale.stockAfter;
    for (const variantId of sale.oversold) {
      const snapshot = snapshots.find((s) => s.variantId === variantId);
      oversoldItems.push({ name: snapshot?.productNameSnapshot ?? variantId, size: snapshot?.sizeSnapshot ?? "", color: snapshot?.colorSnapshot ?? "" });
    }

    if (pricing.couponId) await incrementCouponUsage(tx, pricing.couponId);
    // Incomplete orders (docs/INCOMPLETE_ORDERS.md): this phone's open lead became this order.
    await convertLeadsForOrder(tx, { id: created.id, customerPhone: created.customerPhone, sessionId: created.sessionId }, Boolean(opts.changedByAdminId));

    // Payment ledger (docs/PAYMENT_LEDGER.md): the settlement that pays for this order, in the same transaction.
    if (opts.gatewaySettlement) await recordGatewaySettlement(tx, { orderId: created.id, ...opts.gatewaySettlement });
    if (opts.reservedStoreCredit) await settleReservedStoreCredit(tx, { orderId: created.id, ...opts.reservedStoreCredit });
    let paidFromBalance = false;
    if (opts.storeCreditCustomerId && opts.storeCreditCustomerId === pricing.customerId) {
      paidFromBalance = Boolean(
        await payWithStoreCredit(tx, {
          orderId: created.id,
          customerId: opts.storeCreditCustomerId,
          idempotencyKey: `credit:order:${created.id}:checkout`,
          adminId: opts.changedByAdminId ?? null,
        }),
      );
    }
    if (opts.markPaidByAdminId) await recordMarkedPaid(tx, created.id, opts.markPaidByAdminId);
    if (opts.confirmWhenPaid && paidFromBalance) {
      const now = await tx.order.findUniqueOrThrow({ where: { id: created.id }, select: { status: true, paymentStatus: true } });
      if (now.status === "PENDING" && now.paymentStatus === "PAID") {
        await applyOrderTransition(tx, created.id, { status: "CONFIRMED", note: "Paid from store balance" });
      }
    }
    if (opts.confirmByAdminId) {
      const now = await tx.order.findUniqueOrThrow({ where: { id: created.id }, select: { status: true } });
      if (now.status === "PENDING") {
        await applyOrderTransition(tx, created.id, { status: "CONFIRMED", note: "Confirmed on the phone when the order was entered" }, { adminId: opts.confirmByAdminId });
      }
    }

    // Phase 8: the side-effect intents commit (or roll back) WITH the order — delivered afterwards by the outbox worker.
    const placed = { aggregateType: "Order", aggregateId: created.id, eventType: "order.placed.v1" } as const;
    const intents: OutboxIntent[] = [
      { ...placed, consumer: "customer-order-sms", eventKey: `order:${created.id}:placed`, payload: { orderId: created.id, touchpoint: opts.customerSmsTouchpoint ?? "PLACED" } },
      { ...placed, consumer: "admin-order-alert-sms", eventKey: `order:${created.id}:placed`, payload: { orderId: created.id } },
    ];
    if (opts.gatewaySettlement) {
      intents.push({ aggregateType: "Order", aggregateId: created.id, eventType: "payment.settled.v1", consumer: "payment-receipt-email", eventKey: `order:${created.id}:paid`, payload: { orderId: created.id } });
    }
    // The ad click behind a storefront order, kept for the delivered-order signals (lib/ad-signals/).
    if (opts.metaContext) await recordAttribution(tx, created.id, opts.metaContext);
    // Meta's and TikTok's Purchase wait for the confirm unless the store's setting says "placed"
    // (lib/meta/confirmed-purchase.ts). An order confirmed in this same transaction was confirmed before its attribution
    // existed, so its intent is recorded here too. One outbox key per order: the later confirm never sends a second one.
    if (opts.metaContext) {
      const nowStatus = await tx.order.findUniqueOrThrow({ where: { id: created.id }, select: { status: true } });
      if (sendsPurchaseWhenPlaced(nowStatus.status)) intents.push(...(await confirmedPurchaseIntents(tx, created.id, new Date())));
    }
    // Rules (modules/automation): one intent when an enabled new-order rule could apply.
    intents.push(...(await automationIntents(tx, { orderId: created.id, trigger: "PLACED" })));
    await recordOutboxEvents(tx, intents);

    return opts.gatewaySettlement || opts.markPaidByAdminId || opts.reservedStoreCredit || paidFromBalance
      ? tx.order.findUniqueOrThrow({ where: { id: created.id }, include })
      : created;
    // Prisma's default is 5 s. A five-line paid checkout on a busy database ran past it (live, 2026-12-24) and the whole
    // order rolled back after the gateway had taken the money.
  }, { maxWait: 10_000, timeout: 30_000 });

  notify({
    type: "order.created",
    title: `New order ${order.orderNumber}`,
    body: `${order.customerName} · ${new Set(snapshots.map((s) => s.variantId)).size} item(s)`,
    link: `/admin/orders/${order.id}`,
  });
  warnOnOrderBurst(order.customerPhone, order.id);

  if (oversoldItems.length > 0) {
    notify({
      type: "product.low_stock",
      title: `Oversold on paid order ${order.orderNumber}`,
      body: oversoldItems.map((i) => `${i.name}${formatVariantSuffix(i.size, i.color)}`).join(", "),
      link: `/admin/orders/${order.id}`,
    });
  }

  // A real purchase just happened — the server-side cart mirror (if any) is stale now, so the
  // abandonment sweep must not fire on it.
  if (pricing.customerId) {
    clearCart(pricing.customerId).catch((err) => captureError(err, { msg: "[cart] clear after order failed:" }));

    // Same Steadfast fraud_check the admin used to trigger by hand with "Check score" on the order
    // list — fired automatically the moment the order lands, so the delivery-score badge is already
    // populated by the time anyone opens the order. Fire-and-forget: Steadfast being slow/down must
    // never delay or fail checkout.
    checkAndUpdateDeliveryScore(pricing.customerId, order.customerPhone, "checkout").catch((err) =>
      captureError(err, { msg: `[courier] auto delivery-score check failed for order ${order.orderNumber}:` }),
    );
  }

  // Materials a fill-to-order line reserved may be shared with other products: refresh what those sell.
  notifyStockMoved(fillMoved);
  for (const [variantId, remaining] of stockAfter) {
    const row = pricing.rows?.get(variantId);
    if (!row) continue;
    // A fill-to-order variant normally holds no filled bottles (its low point is what it can make — the stock hub).
    if (row.product.trackInventory && !row.product.fillToOrder && remaining <= row.product.lowStockThreshold) {
      notify({
        type: "product.low_stock",
        title: `Low stock: ${row.product.name}`,
        body: `${formatVariantLabel(row.size, row.color, "/") || row.sku} — ${Math.max(0, remaining)} left`,
        link: `/admin/products/${row.productId}/edit`,
      });
    }
  }

  return order;
}

export async function createOrder(
  input: CheckoutInput,
  customerId: string | null = null,
  // Only the admin "Create order" path sets changedByAdminId/statusNote — attributes the order's opening PENDING
  // statusHistory entry to the staff member who entered it. idempotencyKey comes from the Idempotency-Key header;
  // metaContext (storefront checkout only) marks a website conversion to report to Meta.
  opts: {
    changedByAdminId?: string;
    statusNote?: string;
    idempotencyKey?: string | null;
    metaContext?: MetaRequestContext;
    markPaidByAdminId?: string;
    /** Pay from this customer's store balance (the signed-in account, or the customer staff selected). */
    storeCreditCustomerId?: string | null;
    /** Store balance covered the whole order: confirm it like a settled online payment. */
    initialStatus?: "CONFIRMED";
    /** D24: a staff-entered phone order confirmed on the call (insertOrderRecord confirms it in the same transaction). */
    confirmByAdminId?: string;
    /** Staff pricing on a manual order: free delivery and/or an agreed final total (applyStaffPricing). */
    staffPricing?: StaffPricing;
  } = {},
) {
  // Idempotency: one lock-and-dedupe mechanism, keyed by the Idempotency-Key header when the client sends one (durable:
  // Order.idempotencyKey is unique), else by the storefront's own client-generated sessionId (the pre-existing
  // double-submit guard — never by phone: a phone+total match once let anyone who knew a stranger's phone number and
  // order total get that stranger's order echoed back). Scoped to still-PENDING/UNPAID orders for the session fallback,
  // so a genuine retry after FAILED/CANCELLED creates a fresh attempt.
  const key = opts.idempotencyKey ?? null;
  if (key) {
    const existing = await prisma.order.findUnique({ where: { idempotencyKey: key }, include });
    if (existing) return existing;
  }

  input = withCheckoutDistrict(input);
  const derived = await deriveOrderPricing(input, customerId);
  const pricing = opts.staffPricing ? applyStaffPricing(derived, opts.staffPricing, await getCurrency()) : derived;

  // A shopper's repeat taps each carry a fresh Idempotency-Key once the previous order went through (2026-11-28: a sheet
  // left open over the confirmation page took 40 orders from one shopper in 80 seconds). So on the storefront a key never
  // waves through a second order from the same browser session and phone for the same total within two minutes — the
  // first order is answered instead. Staff-entered orders (changedByAdminId) keep key-only semantics.
  const storefrontSession = !opts.changedByAdminId && input.sessionId ? input.sessionId : null;
  const lockKey = storefrontSession
    ? namespace.lock(`order-create:${storefrontSession}`)
    : key
      ? namespace.lock(`order-idem:${key}`)
      : null;
  const recentSameOrder = (requirePhone: boolean) =>
    prisma.order.findFirst({
      where: {
        deletedAt: null,
        status: requirePhone ? { in: ["PENDING", "CONFIRMED"] } : "PENDING",
        paymentStatus: "UNPAID",
        sessionId: input.sessionId,
        ...(requirePhone ? { customerPhone: input.customerPhone } : {}),
        total: pricing.total,
        createdAt: { gte: new Date(Date.now() - 2 * 60 * 1000) },
      },
      orderBy: { createdAt: "desc" },
      include,
    });
  const findDuplicate = async () => {
    if (key) {
      const byKey = await prisma.order.findUnique({ where: { idempotencyKey: key }, include });
      if (byKey || !storefrontSession) return byKey;
      return recentSameOrder(true);
    }
    return input.sessionId ? recentSameOrder(false) : null;
  };

  if (lockKey) {
    // Closes the gap between checking for a duplicate and committing the new order. Best-effort like every other use of
    // this Redis client: if Redis is unreachable, fail open — with an Idempotency-Key the unique index is the backstop.
    const acquired = await redis.set(lockKey, "1", "PX", 10_000, "NX").catch(() => "OK");
    if (!acquired) {
      // Another request for this exact key/session already holds the lock — poll briefly for its row.
      for (let attempt = 0; attempt < 10; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        const existing = await findDuplicate();
        if (existing) return existing;
      }
    } else {
      const duplicate = await findDuplicate();
      if (duplicate) {
        await redis.del(lockKey).catch(() => {});
        return duplicate;
      }
    }
  }

  try {
    return await insertOrderRecord(input, pricing, { status: "PENDING" }, {
      changedByAdminId: opts.changedByAdminId,
      statusNote: opts.statusNote,
      idempotencyKey: key,
      metaContext: opts.metaContext,
      markPaidByAdminId: opts.markPaidByAdminId,
      storeCreditCustomerId: opts.storeCreditCustomerId ?? null,
      confirmWhenPaid: opts.initialStatus === "CONFIRMED",
      confirmByAdminId: opts.confirmByAdminId,
    });
  } catch (err) {
    // Two requests with the same key raced past the lock (Redis down): the unique index let exactly one in.
    if (key && err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const existing = await prisma.order.findUnique({ where: { idempotencyKey: key }, include });
      if (existing) return existing;
    }
    throw err;
  } finally {
    // The row is committed (or the attempt failed) — release the lock rather than wait out its TTL.
    if (lockKey) await redis.del(lockKey).catch(() => {});
  }
}

export interface StaffPricing {
  freeDelivery: boolean;
  finalTotal?: number;
  /** ERP OS W4: when set, a cut past this policy is refused with 409 PRICE_CUT_NEEDS_APPROVAL (the caller files a request). */
  approvalPolicy?: PriceCutPolicy | null;
}

/**
 * Staff pricing on a phone order: many customers pay a little less, or get delivery free. Applied to the server's own
 * quote, before the order is written, with the one totals formula (computeOrderTotals) — so the order, the courier's
 * COD amount and the books all carry the same number from the start, exactly as a later "Adjust price" would.
 *   freeDelivery: the delivery charge is waived (shippingFee keeps the zone's fee, shippingWaived = true).
 *   finalTotal:   the total becomes exactly this; the difference from the computed total is the price adjustment.
 */
export function applyStaffPricing<P extends DerivedOrderPricing>(pricing: P, staff: StaffPricing, currency: string): P {
  const m = (v: number | undefined) => fromMajor(String(v ?? 0), currency);
  const exclusive = pricing.taxMode === "EXCLUSIVE";
  if (staff.freeDelivery && exclusive && (pricing.shippingTaxAmount ?? 0) > 0) {
    throw AppError.badRequest("Free delivery can't be set here while tax is charged on delivery — adjust the final amount instead");
  }
  const shippingWaived = Boolean(pricing.shippingWaived) || staff.freeDelivery;
  const base = computeOrderTotals({
    subtotal: m(pricing.subtotal),
    bundleDiscount: m(pricing.bundleDiscount),
    couponDiscount: m(pricing.couponDiscount),
    shippingCharged: shippingWaived ? m(0) : m(pricing.shippingFee),
    taxAdded: exclusive ? m(pricing.taxAmount) : m(0),
    priceAdjustment: m(0),
  });
  const computed = toMajor(base.total);
  const priceAdjustment = staff.finalTotal === undefined ? 0 : Math.round((staff.finalTotal - computed) * 100) / 100;
  if (priceAdjustment < -100000 || priceAdjustment > 100000) throw AppError.badRequest("That final amount is too far from the order's price");
  if (staff.approvalPolicy && priceCutNeedsApproval(priceAdjustment, Number(pricing.subtotal), staff.approvalPolicy)) {
    throw new AppError(409, "A price cut this big needs the owner's OK", { code: "PRICE_CUT_NEEDS_APPROVAL", requestedAdjustment: priceAdjustment });
  }
  return { ...pricing, shippingWaived, priceAdjustment, total: staff.finalTotal ?? computed };
}

function staffPricingNote(staff: StaffPricing, reason: string | null): string {
  const parts = [staff.freeDelivery ? "free delivery" : null, staff.finalTotal !== undefined ? `agreed total ${staff.finalTotal}` : null].filter(Boolean);
  return parts.length ? ` — ${parts.join(", ")}${reason ? ` (${reason})` : ""}` : "";
}

/** The admin "Create order" page's entrypoint — for phone/Facebook orders a staff member types in
 * themselves. Deliberately a thin wrapper around createOrder rather than a parallel implementation:
 * routing through the exact same stock-decrement/pricing/snapshot transaction is what guarantees a
 * manually-entered order can never drift out of sync with real stock or the catalog's current
 * price — there is only one order-creation code path, admin or storefront. A manual order defaults
 * to the same UNPAID-until-collected state as any other COD order unless staff tick "paid"; then the
 * payment ledger records a MANUAL settlement inside the order's own insert transaction (never a
 * separate follow-up write that could half-apply). */
export async function createManualOrder(input: AdminCreateOrderInput, adminId: string, idempotencyKey?: string | null, permissions?: readonly string[]) {
  const inShop = Boolean(input.soldInShop);
  // Sold in the shop: nothing is delivered, so no delivery charge — that alone is not a price change.
  const freeDelivery = Boolean(input.freeDelivery) || inShop;
  const staffPricing = freeDelivery || input.finalTotal !== undefined ? { freeDelivery, finalTotal: input.finalTotal } : undefined;
  const changesPrice = Boolean(input.freeDelivery) || input.finalTotal !== undefined;
  // Setting the price on entry is the same power as Adjust price afterwards (orders.adjust_price).
  if (changesPrice && permissions && !permissions.includes("orders.adjust_price")) {
    throw new AppError(403, "Changing the price or delivery charge needs the Adjust price permission", { code: "FORBIDDEN" });
  }
  // The owner keeping the cash is an owner drawing — the same power as Owner money (finance.sensitive).
  if (inShop && input.shopCashTo === "OWNER" && permissions && !permissions.includes("finance.sensitive")) {
    throw new AppError(403, "Only the owner can record keeping the cash", { code: "FORBIDDEN" });
  }
  // A shop sale has no delivery to waive: only a price agreed by hand is worth a word in the note.
  const notedPricing = inShop ? (input.finalTotal !== undefined ? { freeDelivery: false, finalTotal: input.finalTotal } : undefined) : staffPricing;
  const pricingWords = notedPricing ? staffPricingNote(notedPricing, input.pricingNote ?? null) : "";
  // Chat to order: the conversation must exist before anything is created (an unknown id makes no order).
  if (input.conversationId && !(await prisma.conversation.findUnique({ where: { id: input.conversationId }, select: { id: true } }))) {
    throw AppError.notFound("That conversation no longer exists");
  }
  // The optional parts this store requires (Settings › New order form).
  const asked = missingNewOrderParts(readNewOrderForm((await getSettings()).newOrderForm), input);
  if (asked.length) throw AppError.badRequest(`Fill in: ${asked.map((p) => NEW_ORDER_PART_ASKED[p]).join(", ")}`, { code: "PART_MISSING", parts: asked });
  const ownFields = await checkNewOrderFields(input.ownFields);
  // ERP OS W4: a staff member without orders.approve_price_cut whose agreed total cuts past the owner's limit.
  const approvalPolicy = staffPricing?.finalTotal !== undefined && permissions && !permissions.includes(APPROVE_PRICE_CUT) ? await getApprovalPolicy() : null;
  const create = (pricing: StaffPricing | undefined, words: string) =>
    createOrder(input, input.customerId ?? null, {
      changedByAdminId: adminId,
      statusNote: `${inShop ? "Sold in the shop, paid in cash" : "Order manually entered from the admin panel"}${words}`,
      staffPricing: pricing,
      idempotencyKey,
      markPaidByAdminId: input.markPaid || inShop ? adminId : undefined,
      confirmByAdminId: input.confirmNow || inShop ? adminId : undefined,
      // Staff may apply the selected customer's store balance (§16: usable on manual orders); the rest stays due.
      storeCreditCustomerId: input.useStoreCredit && input.customerId ? input.customerId : null,
    });
  let order: Awaited<ReturnType<typeof createOrder>>;
  let pendingCut: number | null = null;
  try {
    order = await create(staffPricing && approvalPolicy ? { ...staffPricing, approvalPolicy } : staffPricing, pricingWords);
  } catch (err) {
    if (!(err instanceof AppError) || (err.details as { code?: string } | undefined)?.code !== "PRICE_CUT_NEEDS_APPROVAL") throw err;
    // Paid now (or sold in the shop) can't wait: a paid total is frozen (PL-7), so the owner must agree first.
    if (inShop || input.markPaid) {
      throw new AppError(409, "A price cut this big needs the owner's OK — save the order unpaid so the owner can approve it, or ask the owner to enter it", { code: "PRICE_CUT_NEEDS_APPROVAL" });
    }
    // The order is made at the normal price (free delivery still applies); the cut waits for the owner.
    pendingCut = (err.details as { requestedAdjustment: number }).requestedAdjustment;
    const withoutCut = staffPricing!.freeDelivery ? { freeDelivery: true } : undefined;
    order = await create(withoutCut, withoutCut ? staffPricingNote(withoutCut, null) : "");
  }
  if (pendingCut !== null) await requestPriceCut(order.id, pendingCut, input.pricingNote ?? null, adminId);
  // A replayed create (same idempotency key) lands here again with the same order: setting the link twice is harmless.
  if (input.conversationId || input.heardFrom) {
    await prisma.order.update({ where: { id: order.id }, data: { ...(input.conversationId ? { conversationId: input.conversationId } : {}), ...(input.heardFrom ? { heardFrom: input.heardFrom } : {}) } });
  }
  if (Object.keys(ownFields).length) await saveOwnFieldValues("orders", order.id, { values: ownFields }, adminId);
  // Entered from an incomplete order (Orders › Incomplete › Create order): that lead is now this order.
  if (input.checkoutLeadId) await markLeadOrderedByStaff(input.checkoutLeadId, order.id, adminId);

  if (inShop) return { ...(await handOverInShop(order.id, input, adminId, permissions)) };
  return getOrderById(order.id);
}

/** Sold in the shop: delivered now (no courier), and its cash put where it went — the shop's cash account, or the
 * owner's pocket (docs/SHOP_CASH_SALE.md). A replayed create finds it already delivered and its cash already moved
 * (every finance step is keyed by the order). The order stands even if the books step fails: that is reported. */
async function handOverInShop(orderId: string, input: AdminCreateOrderInput, adminId: string, permissions?: readonly string[]) {
  const current = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true } });
  if (current.status !== "DELIVERED") await changeOrderStatus(orderId, { status: "DELIVERED", note: "Handed over in the shop" }, adminId);
  let shopCash: ShopCashResult | { error: string };
  try {
    const admin = await prisma.adminUser.findUnique({ where: { id: adminId }, select: { email: true } });
    shopCash = await settleShopCashSale(
      orderId,
      { to: input.shopCashTo ?? "CASH", financialAccountId: input.shopCashAccountId ?? null },
      { type: "ADMIN", adminId, label: admin?.email ?? `admin:${adminId}`, permissions: permissions ?? [] },
    );
  } catch (err) {
    captureError(err, { msg: "[orders] shop cash sale: books step failed", orderId });
    shopCash = { error: err instanceof Error ? err.message : "The books could not record the cash" };
  }
  return { ...(await getOrderById(orderId)), shopCash };
}

/** Manual variantId -> Product join shared by getOrderById (admin) and getOrderForCustomer —
 * OrderItem has no Prisma relation to ProductVariant, only a plain id column, so this is the one
 * place that resolves it. `requireAvailable: true` (customer "Reorder") hides the product/thumbnail
 * link the moment it's not currently purchasable; admin never needs that gate — a staff member
 * should be able to open a product from an order regardless of its current stock/active state. */
async function attachLiveItemInfo<T extends { variantId: string }>(
  items: T[],
  opts: { requireAvailable: boolean },
): Promise<(T & { live: OrderItemLiveInfo | null })[]> {
  const variantIds = items.map((i) => i.variantId);
  const variants = await prisma.productVariant.findMany({
    where: { id: { in: variantIds } },
    select: {
      id: true,
      price: true,
      compareAtPrice: true,
      stock: true,
      isActive: true,
      markedSoldOut: true,
      product: {
        select: {
          id: true,
          slug: true,
          name: true,
          basePrice: true,
          compareAtPrice: true,
          trackInventory: true,
          fillToOrder: true,
          stockPolicy: true,
          markedSoldOut: true,
          isActive: true,
          deletedAt: true,
          images: { take: 1, orderBy: { sortOrder: "asc" }, select: { url: true } },
        },
      },
    },
  });
  // Fill to order: such a variant sells its filled bottles plus what can still be made (one read, only when present).
  const filling = variants.filter((v) => sellsPastShelf(v.product));
  const made = filling.length ? await fillCapacity(prisma, { variantIds: filling.map((v) => v.id), cached: true }) : null;
  const variantById = new Map(variants.map((v) => [v.id, made && sellsPastShelf(v.product) ? applyCapacity(made, [v])[0]! : v]));
  // The reorder price is the current server-resolved selling price (flash included) — a display cache for the cart,
  // re-quoted at checkout like any other cart line (PRICING_INVARIANTS §7).
  const byProduct = new Map<string, PriceableProduct>();
  for (const v of variants) {
    const entry = byProduct.get(v.product.id) ?? { id: v.product.id, basePrice: v.product.basePrice, compareAtPrice: v.product.compareAtPrice, variants: [] };
    entry.variants!.push({ id: v.id, price: v.price, compareAtPrice: v.compareAtPrice, isActive: v.isActive });
    byProduct.set(v.product.id, entry);
  }
  const pricing = await priceProductsForDisplay([...byProduct.values()]);

  return items.map((item) => {
    const variant = variantById.get(item.variantId);
    // What a shopper can buy again: a variant the shop marked sold out has nothing to sell, whatever its stock.
    const forSale = variant ? withMarkedSoldOut(variant.product.trackInventory, variant.product.markedSoldOut, [variant]) : null;
    const sellStock = forSale?.variants[0]!.stock ?? 0;
    const available =
      variant && forSale && variant.isActive && variant.product.isActive && !variant.product.deletedAt && isAvailable(forSale.trackInventory, sellStock);
    const usable = opts.requireAvailable ? available : Boolean(variant);
    return {
      ...item,
      live:
        usable && variant
          ? {
              productId: variant.product.id,
              productSlug: variant.product.slug,
              productName: variant.product.name,
              imageUrl: variant.product.images[0]?.url ?? null,
              price: pricing.get(variant.product.id)?.variants[variant.id]?.selling ?? Number(variant.price ?? variant.product.basePrice),
              maxStock: maxSellableQuantity(forSale!.trackInventory, sellStock),
            }
          : null,
    };
  });
}

export async function getOrderById(id: string) {
  const order = await prisma.order.findUnique({ where: { id }, include });
  if (!order) throw AppError.notFound("Order not found");
  const [items, payment] = await Promise.all([attachLiveItemInfo(order.items, { requireAvailable: false }), getOrderPaymentSummary(id)]);
  return { ...order, items, payment };
}

/** The admin order detail's related records — return/exchange requests, the courier-loss ledger, whether this order is an
 * exchange replacement, and the customer's cached delivery score. Read-only, and only for the admin detail view (not every
 * internal getOrderById caller). */
export async function getAdminOrderContext(order: { id: string; customerId: string | null; customerPhone?: string; sessionId?: string | null; heardFrom?: string | null; conversationId?: string | null; receivedBackAt?: Date | null }) {
  const [returnRequests, courierLosses, exchangeSource, deliveryScores, inHistory, duplicates, courierChecks, sources, counted, ownTags, customerOwnTags, ownFields, invoiceFields] = await Promise.all([
    prisma.returnRequest.findMany({
      where: { orderId: order.id },
      orderBy: { createdAt: "desc" },
      include: { exchangeOrder: { select: { id: true, orderNumber: true, status: true, total: true, createdAt: true } } },
    }),
    prisma.courierLossEvent.findMany({ where: { orderId: order.id }, orderBy: { createdAt: "asc" } }),
    prisma.returnRequest.findFirst({ where: { exchangeOrderId: order.id }, select: { id: true, order: { select: { id: true, orderNumber: true } } } }),
    order.customerId ? deliveryScoresByCustomerId([order.customerId]) : Promise.resolve(new Map<string, DeliveryScore>()),
    isOrderFinished(order.id),
    findPossibleDuplicates([order.id]),
    order.customerPhone ? courierCheckPoints(order.customerPhone).catch(() => []) : Promise.resolve([]),
    // Where the order came from — advisory; a failed lookup is logged and never blocks the order page.
    orderSourcesOrNothing([{ id: order.id, sessionId: order.sessionId ?? null, heardFrom: order.heardFrom ?? null, conversationId: order.conversationId ?? null }]),
    countedSince(prisma, order.id, order.receivedBackAt ?? null),
    ownTagsOfOrders([order.id]),
    order.customerId ? ownTagsOfCustomers([order.customerId]) : Promise.resolve(new Map<string, never>()),
    ownFieldsOf("orders", [order.id]),
    invoiceFieldsOf(order.id),
  ]);
  return {
    /** Items counted on the shelf after the parcel was scanned back — asked when it is received (parcel-scans/counted-since.ts). */
    countedSince: counted ? { at: counted.at.toISOString(), orderItemIds: counted.orderItemIds } : null,
    /** Where the order came from (order-source.ts); null when nothing is known, left out when the lookup failed. */
    source: sources ? (sources.get(order.id) ?? null) : undefined,
    /** The store's own tags (docs/OWN_TAGS.md), on the order and on its customer. */
    ownTags: ownTags.get(order.id) ?? [],
    ownFields: ownFields.get(order.id) ?? [],
    invoiceFields,
    customerOwnTags: order.customerId ? (customerOwnTags.get(order.customerId) ?? []) : [],
    /** The phone's stored Steadfast checks, newest first (the Courier record card's trend). */
    courierChecks,
    returnRequests,
    possibleDuplicateOf: duplicates.get(order.id) ?? null,
    courierLosses,
    exchangeOf: exchangeSource ? { returnRequestId: exchangeSource.id, order: exchangeSource.order } : null,
    deliveryScore: order.customerId ? (deliveryScores.get(order.customerId) ?? null) : null,
    /** Finished — nothing left to do; listed in Order history, out of the daily work list (order-history.ts). */
    inHistory,
  };
}

/** Powers bulk label printing — fetches many orders in one round-trip instead of N single-order
 * GETs. Re-sorts to match the caller's id order and silently drops any id no longer found (e.g. an
 * order permanently deleted between selection and print) rather than failing the whole batch. */
export async function getOrdersByIds(ids: string[]) {
  const [orders, payments] = await Promise.all([prisma.order.findMany({ where: { id: { in: ids } }, include }), summarizeOrderPayments(ids)]);
  // Labels print the courier's COD amount from the payment ledger (`payment.codToCollect`), never `total`.
  const byId = new Map(orders.map((o) => [o.id, { ...o, payment: payments.get(o.id) }]));
  return ids.map((id) => byId.get(id)).filter((o): o is NonNullable<typeof o> => Boolean(o));
}

/** Most orders returned per phone by getOrdersByPhones (newest first). */
export const ORDERS_PER_PHONE = 20;

/**
 * A phone's orders for the Tahafi chat app (service key, 2026-12-04): enough to see "already ordered ORD-…, delivered /
 * returned / cancelled" next to a chat. Deliberately small: no address, email, notes, payments or courier data, so the
 * key that opens it learns nothing the chat itself did not already show. Trash (deletedAt) is left out.
 */
export async function getOrdersByPhones(phones: string[], sinceDays: number) {
  const unique = [...new Set(phones)];
  const since = new Date(Date.now() - sinceDays * 86_400_000);
  const rows = await prisma.order.findMany({
    where: { customerPhone: { in: unique }, deletedAt: null, createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
    take: unique.length * ORDERS_PER_PHONE,
    select: {
      id: true,
      orderNumber: true,
      customerPhone: true,
      customerName: true,
      status: true,
      total: true,
      heardFrom: true,
      createdAt: true,
      statusChangedAt: true,
      items: { select: { productNameSnapshot: true, sizeSnapshot: true, colorSnapshot: true, quantity: true, returnedQuantity: true } },
    },
  });
  const perPhone = new Map<string, number>();
  return rows
    .filter((o) => {
      const n = perPhone.get(o.customerPhone) ?? 0;
      perPhone.set(o.customerPhone, n + 1);
      return n < ORDERS_PER_PHONE;
    })
    .map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      phone: o.customerPhone,
      customerName: o.customerName,
      status: o.status,
      total: Number(o.total),
      heardFrom: o.heardFrom,
      createdAt: o.createdAt,
      statusChangedAt: o.statusChangedAt,
      items: o.items.map((i) => ({ name: i.productNameSnapshot, size: i.sizeSnapshot, color: i.colorSnapshot, quantity: i.quantity, returned: i.returnedQuantity })),
    }));
}

/** Ownership-checked order detail for a logged-in customer's own order page. Attaches live
 * per-item availability (current price/stock/image) via the same manual variantId -> Product join
 * used elsewhere in this file (OrderItem has no Prisma relation to ProductVariant, only a plain
 * id column) — this is what "Reorder" checks before adding anything back to the cart. */
export async function getOrderForCustomer(customerId: string, orderId: string) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include });
  if (!order || order.deletedAt || order.customerId !== customerId) throw AppError.notFound("Order not found");

  const items = await attachLiveItemInfo(order.items, { requireAvailable: true });

  const returnRequests = await prisma.returnRequest.findMany({
    where: { orderId },
    orderBy: { createdAt: "desc" },
    include: { exchangeOrder: { select: { id: true, orderNumber: true, status: true, total: true, createdAt: true } } },
  });

  return { ...order, items, returnRequests, invoiceFields: await invoiceFieldsOf(orderId) };
}

/** Guest order tracking — requires the phone on the order too, so an order number alone (visible in a shared link, browser history, etc.) isn't enough to see someone else's address. */
export async function trackOrder(orderNumber: string, phone: string) {
  const order = await prisma.order.findUnique({ where: { orderNumber }, include });
  if (!order || order.deletedAt || order.customerPhone !== phone) throw AppError.notFound("Order not found");
  return order;
}

// Two minutes is the same window createOrder's duplicate-submit guard uses — long enough that a
// customer who just got redirected to the gateway and immediately bounces back isn't told their own
// in-flight attempt is "in progress" by mistake, short enough that a genuinely abandoned session
// doesn't block a real retry for long.
const ACTIVE_SESSION_RETRY_GRACE_MS = 2 * 60 * 1000;

/** Starts a fresh payment attempt on an existing order — the storefront's "Retry payment" action
 * after a failed/abandoned checkout. Ownership-checked the same way trackOrder is (orderNumber +
 * phone, no account required). Deliberately scoped to still-PENDING orders only: stock is still
 * reserved for those, so nothing else needs to happen before starting a new PaymentSession. A
 * CANCELLED order (stock already restocked) requires a fresh checkout instead — retrying it here
 * would need to re-reserve stock that may already have been sold to someone else. */
export async function retryPayment(orderNumber: string, phone: string, ipAddress?: string) {
  const order = await prisma.order.findUnique({ where: { orderNumber }, include: { items: true } });
  if (!order || order.deletedAt || order.customerPhone !== phone) throw AppError.notFound("Order not found");
  if (order.paymentMethod === "COD") throw AppError.badRequest("This order is Cash on Delivery");
  if (["PAID", "REFUNDED", "PARTIALLY_REFUNDED", "CREDITED"].includes(order.paymentStatus)) {
    throw AppError.badRequest("This order is already settled");
  }
  if (order.status !== "PENDING") {
    throw AppError.badRequest("This order can no longer be paid online — please contact support");
  }

  // Closes the gap between checking for an existing ACTIVE session and starting a new one — same
  // best-effort Redis lock pattern as createOrder's duplicate-submit guard, just order-scoped
  // instead of storefront-sessionId-scoped (retry has no client-generated sessionId to key off).
  // The DB-level one-ACTIVE-session-per-order partial unique index is the real backstop either way.
  const lockKey = namespace.lock(`payment-retry:${order.id}`);
  const acquired = await redis.set(lockKey, "1", "PX", 10_000, "NX").catch(() => "OK");
  if (!acquired) throw AppError.conflict("A payment attempt is already in progress for this order");

  try {
    const active = await prisma.paymentSession.findFirst({ where: { orderId: order.id, status: "ACTIVE" } });
    if (active) {
      if (Date.now() - active.createdAt.getTime() < ACTIVE_SESSION_RETRY_GRACE_MS) {
        throw AppError.conflict("A payment attempt is already in progress — please finish or wait a moment before retrying");
      }
      // Stale — no callback ever arrived and it's outlasted the grace window. Expire it explicitly
      // rather than leaving it for the reconciliation cron, so retry isn't blocked waiting on the
      // next sweep.
      await prisma.paymentSession.update({ where: { id: active.id }, data: { status: "EXPIRED" } });
    }
    return await startPaymentSession(order, ipAddress);
  } finally {
    await redis.del(lockKey).catch(() => {});
  }
}

/** "Now" and the store's confirmation policy — what the time-based queues (confirmation, needs action) are judged by. */
export interface OrderWhereContext {
  now: Date;
  /** The store's time zone: a "Placed from / to" day is that whole day in the store's calendar. */
  timeZone: string;
  policy: ConfirmationPolicy;
  parcel: ParcelPolicy;
  codPendingHours: number;
}
export async function orderWhereContext(now = new Date()): Promise<OrderWhereContext> {
  const [policy, settings, timeZone] = await Promise.all([getConfirmationPolicy(), getSettings(), getTimezone()]);
  const s = settings as { stuckInTransitDays?: number; returnNotBackDays?: number };
  return {
    now,
    timeZone,
    policy,
    codPendingHours: readAlertNumbers(settings).codPendingHours,
    parcel: { stuckInTransitDays: s.stuckInTransitDays ?? DEFAULT_PARCEL_POLICY.stuckInTransitDays, returnNotBackDays: s.returnNotBackDays ?? DEFAULT_PARCEL_POLICY.returnNotBackDays },
  };
}

/** Shared by listOrders and exportOrdersCsv so the two never drift on what a given filter set matches. */
function buildOrderWhere(query: OrderListQuery, ctx: OrderWhereContext) {
  return {
    // "deleted=true" is the dedicated admin restore view (only soft-deleted orders); otherwise the
    // normal listing never shows them.
    deletedAt: query.deleted === "true" ? { not: null } : null,
    // `statusIn` (a quick-filter preset like "Cancelled/Returned") takes priority over the plain
    // single-value `status` filter when both are somehow present.
    ...(query.statusIn?.length ? { status: { in: query.statusIn } } : query.status ? { status: query.status } : {}),
    ...(query.paymentStatus ? { paymentStatus: query.paymentStatus } : {}),
    ...(query.paymentMethod ? { paymentMethod: query.paymentMethod } : {}),
    ...(query.courierBooked === "true"
      ? { courierConsignmentId: { not: null } }
      : query.courierBooked === "false"
        ? { courierConsignmentId: null }
        : {}),
    ...(query.courierStatus ? { courierStatus: query.courierStatus } : {}),
    ...(query.shippingDivision ? { shippingDivision: query.shippingDivision } : {}),
    ...(query.shippingDistrict ? { shippingDistrict: query.shippingDistrict } : {}),
    ...(query.ownTag ? { ownTags: { some: { tagId: query.ownTag } } } : {}),
    ...(query.ownField ? orderOwnFieldWhere(query.ownField) : {}),
    // The confirmation-call callback queue — implies status PENDING regardless of what `status`/
    // `statusIn` above resolved to, since the frontend only ever sends this on its own (same
    // mutually-exclusive pattern as the other quick filters).
    ...(query.followUpDue === "true" ? { status: "PENDING" as const, followUpAt: { lte: new Date() } } : {}),
    // Order hold (docs/ORDER_HOLD.md): "on" = every held order (the On hold queue), "off" = none (Ready to book).
    ...(query.hold === "on" ? { holdUntil: { not: null } } : query.hold === "off" ? { holdUntil: null } : {}),
    // Owner decision Q6: COD orders still PENDING after the store's codPendingHours — listed for a person to decide; never released automatically.
    ...(query.codPendingStale === "true" ? { status: "PENDING" as const, paymentMethod: "COD" as const, createdAt: { lte: new Date(Date.now() - ctx.codPendingHours * 3_600_000) } } : {}),
    // The refund-risk queue — CANCELLED orders still holding customer money (one shared predicate from the payment
    // ledger), surfaced via the "Cancelled but paid" admin alert (updateOrderStatus/getOrderStats).
    ...(query.cancelledButPaid === "true" ? REFUND_QUEUE_WHERE : {}),
    ...(query.refundDue === "true" ? RETURNED_REFUND_DUE_WHERE : {}),
    ...(query.dateFrom || query.dateTo
      ? {
          createdAt: {
            ...(query.dateFrom ? { gte: typeof query.dateFrom === "string" ? businessDayStartUtc(query.dateFrom, ctx.timeZone) : query.dateFrom } : {}),
            // a day runs to the next day's start (exclusive); a timestamp is inclusive as before
            ...(query.dateTo ? (typeof query.dateTo === "string" ? { lt: businessDayStartUtc(shiftDay(query.dateTo, 1), ctx.timeZone) } : { lte: query.dateTo }) : {}),
          },
        }
      : {}),
    ...(query.search
      ? {
          OR: [
            ...orderSearchOr(query.search),
            // A scanned or pasted parcel code finds its order: exact, indexed matches on the label barcode
            // (trackingNumber) and the courier's consignment id.
            { trackingNumber: { in: searchTextForms(query.search) } },
            { courierConsignmentId: { in: searchTextForms(query.search) } },
          ],
        }
      : {}),
    // Their own AND arms so these ORs can't collide with the search OR above (or with each other).
    ...(query.courierIssue === "true" || query.needsAction === "true" || query.confirmQueue || query.parcelQueue || query.scope
      ? {
          AND: [
            // Order history (finished orders) vs the daily work list (everything else) — order-history.ts.
            ...(query.scope === "history" ? [orderFinishedWhere()] : query.scope === "active" ? [orderInProgressWhere()] : []),
            ...(query.courierIssue === "true" ? [COURIER_ISSUE_WHERE] : []),
            ...(query.needsAction === "true" ? [needsActionWhere(ctx)] : []),
            // Customer confirmation queues (phase 3): Call now / Call later / Escalated (confirmation-queues.ts).
            ...(query.confirmQueue ? [confirmQueueWhere(query.confirmQueue, ctx.now, ctx.policy)] : []),
            // Parcel-operations queues (phase 4): handover pending, coming back, inspection, discrepancy (parcel-queues.ts).
            ...(query.parcelQueue ? [parcelQueueWhere(query.parcelQueue, ctx.now, ctx.parcel)] : []),
          ],
        }
      : {}),
  };
}

/**
 * "Needs action" (Blueprint V2 §K2): every order a person has to look at — the list's default work queue and the stats'
 * `needsAttention` count are this one predicate, so the badge always equals the list. A fresh PENDING order isn't stuck
 * yet; one unconfirmed for a day, or whose callback is due, is. Also: a failed payment on an open order, a courier hold
 * or failed sync, money still held on a cancelled or returned order, and a partial delivery not yet reconciled.
 */
function needsActionWhere({ now, policy }: OrderWhereContext): Prisma.OrderWhereInput {
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  // A held order waits for its date; on the date it needs a person again (whatever its status).
  const notHeld: Prisma.OrderWhereInput = { OR: [{ holdUntil: null }, { holdUntil: { lte: now } }] };
  return {
    OR: [
      { status: "PENDING", createdAt: { lt: dayAgo }, AND: [notHeld] },
      { status: "PENDING", followUpAt: { lte: now } },
      { holdUntil: { lte: now } },
      // An escalated confirmation (wrong number, every try used, too old) waits for an owner or manager.
      escalatedWhere(now, policy),
      { paymentStatus: "FAILED", status: { notIn: ["CANCELLED", "RETURNED", "REFUNDED"] } },
      COURIER_ISSUE_WHERE,
      REFUND_QUEUE_WHERE,
      RETURNED_REFUND_DUE_WHERE,
      { status: "PARTIALLY_DELIVERED", partialDeliveryReconciledAt: null },
    ],
  };
}

/** A parcel still on its way (booked, not yet delivered or closed) that needs a person: the courier has put it on hold,
 * reports it `unknown` ("contact support"), or is waiting on its own approval of a delivery / partial delivery /
 * cancellation (`*_approval_pending` — never final, so the order doesn't move), or its last status sync failed (a stuck or
 * voided booking shows up here first) — the orders list's "Courier issues" queue (Order Operations plan, Phase 0). */
const COURIER_ISSUE_WHERE = {
  courierConsignmentId: { not: null },
  status: { in: [...PRE_SHIPMENT_STATUSES, "SHIPPED"] },
  OR: [
    { courierStatus: { in: ["hold", "unknown"] } },
    { courierStatus: { endsWith: "_approval_pending" } },
    { courierSyncError: { not: null } },
  ],
} satisfies Prisma.OrderWhereInput;

/** Shared by listOrders and exportOrdersCsv — defaults to newest-first when the admin hasn't
 * clicked a sortable column header. The id tie-breaker keeps paging stable: rows sharing a sort value (same status,
 * same total, one status-change transaction) never repeat or go missing between pages. */
function buildOrderOrderBy(query: OrderListQuery): Prisma.OrderOrderByWithRelationInput[] {
  // A confirmation queue keeps its working order (callback time, then oldest) until a column is picked.
  if (!query.sortBy && query.confirmQueue) return confirmQueueOrderBy(query.confirmQueue);
  // So does a parcel queue: the parcel waiting longest first (parcel-queues.ts).
  if (!query.sortBy && query.parcelQueue) return parcelQueueOrderBy(query.parcelQueue);
  const dir = query.sortDir ?? "desc";
  return [{ [query.sortBy ?? "createdAt"]: dir }, { id: dir }];
}

/** `withSource: false` skips the order-source lookup for callers that never show it (the AI's find_orders). */
export async function listOrders(query: OrderListQuery, { withSource = true }: { withSource?: boolean } = {}) {
  const base = buildOrderWhere(query, await orderWhereContext());
  // Daily-pulse drill-down: narrow to exactly the orders the pulse counted for that step and day.
  const idSets = [
    ...(query.opsEvent && query.opsDate ? [{ id: { in: await opsEventOrderIds(query.opsEvent, query.opsDate) } }] : []),
    // An Exception Center item: exactly the orders its count counted (order-exceptions.ts).
    ...(query.exception ? [{ id: { in: await exceptionOrderIds(query.exception) } }] : []),
  ];
  const where = idSets.length > 0 ? { AND: [base, ...idSets] } : base;
  const orderBy = buildOrderOrderBy(query);

  // The list table only ever shows order-level fields (number, customer, total, status, date) —
  // it never touches the full line items or the status timeline. Those are exactly what the shared
  // `include` pulls in (a join per row for items, plus statusHistory joined to changedByAdmin), so
  // skipping them here is what keeps this endpoint fast as order history grows. `items`/`statusHistory`
  // are filled in as empty arrays purely to satisfy the shared `Order` type — the list page never
  // reads them; it reads `itemsSummary` instead (see below), which is deliberately cheap: bounded by
  // one page of orders, not the whole table.
  const result = await paginate(
    query,
    (p) => prisma.order.findMany({ where, orderBy, ...p }),
    () => prisma.order.count({ where }),
  );

  // Independent per-page lookups — run together rather than one after the other.
  const [itemsSummaryByOrderId, deliveryScoreByCustomerId, duplicates, sources, ownTags, ownFields] = await Promise.all([
    buildItemsSummary(result.items.map((o) => o.id)),
    deliveryScoresByCustomerId(result.items.map((o) => o.customerId).filter((id): id is string => id !== null)),
    findPossibleDuplicates(result.items.map((o) => o.id)),
    withSource ? orderSourcesOrNothing(result.items) : Promise.resolve(null),
    ownTagsOfOrders(result.items.map((o) => o.id)),
    ownFieldsOf("orders", result.items.map((o) => o.id), { only: "list" }),
  ]);

  return {
    ...result,
    items: result.items.map((order) => ({
      ...order,
      items: [],
      statusHistory: [],
      itemsSummary: itemsSummaryByOrderId.get(order.id) ?? { totalItems: 0, firstItem: null },
      deliveryScore: order.customerId ? (deliveryScoreByCustomerId.get(order.customerId) ?? null) : null,
      possibleDuplicateOf: duplicates.get(order.id) ?? null,
      // Left out when skipped or failed (the list then shows no logo rather than a false "not known").
      source: sources ? (sources.get(order.id) ?? null) : undefined,
      ownTags: ownTags.get(order.id) ?? [],
      ownFields: ownFields.get(order.id) ?? [],
    })),
  };
}

/**
 * Possible duplicates: for each order still before shipping, another live order (not cancelled, returned or refunded, not
 * in Trash) from the same phone — last 11 digits, so +880 / 880 / 01… match — placed within the store's
 * duplicateOrderHours either side. The
 * closest one is named. Exchange replacements don't count (same customer by design). One query per page, bounded by
 * the createdAt window; advisory only — nothing is blocked or changed.
 */
export async function findPossibleDuplicates(orderIds: string[]): Promise<Map<string, { id: string; orderNumber: string; withinHours: number }>> {
  if (!orderIds.length) return new Map();
  const withinHours = readAlertNumbers(await getSettings()).duplicateOrderHours;
  const rows = await prisma.$queryRaw<Array<{ target: string; id: string; orderNumber: string }>>`
    WITH t AS (
      SELECT o.id, o."createdAt", right(regexp_replace(o."customerPhone", '[^0-9]', '', 'g'), 11) AS phone
      FROM "Order" o
      WHERE o.id = ANY(${orderIds}) AND o."deletedAt" IS NULL AND o.status IN ('PENDING', 'CONFIRMED', 'PROCESSING', 'PACKED')
    )
    SELECT DISTINCT ON (t.id) t.id AS target, e.id, e."orderNumber"
    FROM t
    JOIN "Order" e
      ON e."createdAt" BETWEEN t."createdAt" - (${withinHours}::int * interval '1 hour') AND t."createdAt" + (${withinHours}::int * interval '1 hour')
      AND e.id <> t.id
      AND right(regexp_replace(e."customerPhone", '[^0-9]', '', 'g'), 11) = t.phone
    WHERE t.phone <> '' AND e."deletedAt" IS NULL AND e.status NOT IN ('CANCELLED', 'RETURNED', 'REFUNDED')
      AND NOT EXISTS (SELECT 1 FROM "ReturnRequest" rr WHERE rr."exchangeOrderId" IN (e.id, t.id))
    ORDER BY t.id, abs(extract(epoch FROM e."createdAt" - t."createdAt"))
  `;
  return new Map(rows.map((r) => [r.target, { id: r.id, orderNumber: r.orderNumber, withinHours }]));
}

/** Batched "what's in this order" summary for the admin orders list's Product column — one row of
 * line items per order id, plus a single follow-up ProductVariant/Product join for the first item
 * of each order (for its name/thumbnail/link). Bounded by one page of orders (≈20-100), so it stays
 * cheap even though OrderItem has no Prisma relation to ProductVariant to include directly.
 * `totalItems` counts distinct line items (products), not summed quantity — "+2 more" should read
 * as two more products, not two more units of the first one. */
async function buildItemsSummary(orderIds: string[]) {
  const summaries = new Map<string, { totalItems: number; firstItem: OrderListItemSummary["firstItem"] | null }>();
  if (orderIds.length === 0) return summaries;

  const items = await prisma.orderItem.findMany({
    where: { orderId: { in: orderIds } },
    select: {
      orderId: true,
      variantId: true,
      productNameSnapshot: true,
      sizeSnapshot: true,
      colorSnapshot: true,
      quantity: true,
    },
  });

  const firstItemByOrderId = new Map<string, (typeof items)[number]>();
  // Distinct variants, not rows: a cart line split into a flash-priced and a regular-priced row (D4) is one product.
  const variantsByOrder = new Map<string, Set<string>>();
  for (const item of items) {
    const seen = variantsByOrder.get(item.orderId) ?? new Set<string>();
    seen.add(item.variantId);
    variantsByOrder.set(item.orderId, seen);
    summaries.set(item.orderId, { totalItems: seen.size, firstItem: null });
    if (!firstItemByOrderId.has(item.orderId)) firstItemByOrderId.set(item.orderId, item);
  }

  const variantIds = Array.from(new Set(Array.from(firstItemByOrderId.values(), (i) => i.variantId)));
  const variants = await prisma.productVariant.findMany({
    where: { id: { in: variantIds } },
    select: {
      id: true,
      product: {
        select: { id: true, slug: true, images: { take: 1, orderBy: { sortOrder: "asc" }, select: { url: true } } },
      },
    },
  });
  const variantById = new Map(variants.map((v) => [v.id, v]));

  for (const [orderId, item] of firstItemByOrderId) {
    const variant = variantById.get(item.variantId);
    const existing = summaries.get(orderId)!;
    summaries.set(orderId, {
      ...existing,
      firstItem: {
        name: item.productNameSnapshot,
        size: item.sizeSnapshot,
        color: item.colorSnapshot,
        quantity: item.quantity,
        productId: variant?.product.id ?? null,
        productSlug: variant?.product.slug ?? null,
        imageUrl: variant?.product.images[0]?.url ?? null,
      },
    });
  }

  return summaries;
}

/** Powers the orders-page KPI strip — a handful of parallel count/aggregate queries (no per-row
 * joins) rather than pulling every order into Node to tally, so it stays cheap as order history grows. */
export async function getOrderStats() {
  const ctx = await orderWhereContext();
  const { now } = ctx;

  // "Today" = the store's business day; orders placed = sale orders placed today, revenue = today's realised net sales —
  // the registry's `orders_placed` / `realised_net_sales` (docs/METRICS_REGISTRY.md), the same numbers as the dashboard and BI.
  const [today, pending, needsAttention, followUpDue, cancelledButPaidCount, statusGroups, historyGroups, queueCountList, returnRequestsPending] = await Promise.all([
    computeMetrics({ metrics: ["orders_placed", "realised_net_sales"], range: { preset: "today" } }, now),
    prisma.order.count({ where: { deletedAt: null, status: { in: ["PENDING", "CONFIRMED"] } } }),
    // A fresh PENDING order isn't "stuck" yet — only one sitting unconfirmed for a day, one whose
    // payment gateway callback actually failed, one Steadfast has put "on hold" (couldn't reach the
    // recipient, address issue, etc.), one whose confirmation-call follow-up is due, or one that's
    // CANCELLED with the gateway payment still uncollected-back, is something an admin needs to go
    // look at.
    // The "Needs action" queue's own predicate (needsActionWhere), so this number equals what that view lists.
    prisma.order.count({ where: { deletedAt: null, ...needsActionWhere(ctx) } }),
    // Same predicate as the follow-up arm above, exposed as its own number so the KPI strip and the
    // "Follow-up due" quick-filter pill can both show the exact callback-queue count, not just "how
    // many of several different things need attention" folded into one bucket.
    prisma.order.count({ where: { deletedAt: null, status: "PENDING", followUpAt: { lte: now } } }),
    // Same reasoning as followUpDue above — its own number so the "Cancelled but paid" tile/pill can
    // show the exact refund-risk count, not just its share of the combined needsAttention bucket.
    prisma.order.count({ where: { deletedAt: null, ...REFUND_QUEUE_WHERE } }),
    // Powers the status-filter pills' "(N)" counts — one row per status that has at least one
    // order, zero-filled below for the rest so every pill always shows a count. The pills sit on the daily work list,
    // so they count what it lists: finished orders are counted apart, for Order history (order-history.ts).
    // A scheduled order (on hold for a day) sits on its own Scheduled tab, not in Pending / Confirmed.
    prisma.order.groupBy({ by: ["status"], where: { deletedAt: null, holdUntil: null, ...orderInProgressWhere() }, _count: true }),
    prisma.order.groupBy({ by: ["status"], where: { deletedAt: null, ...orderFinishedWhere() }, _count: true }),
    // One count per quick filter, through the list's own where builder — a queue's badge is exactly what its filter shows.
    Promise.all(ORDER_QUEUE_IDS.map((id) => prisma.order.count({ where: buildOrderWhere(ORDER_QUEUE_FILTERS[id] as OrderListQuery, ctx) }))),
    // Customer return/exchange requests still waiting for a decision (the Return Requests tab).
    prisma.returnRequest.count({ where: { status: "PENDING" } }),
  ]);
  const queueCounts = Object.fromEntries(ORDER_QUEUE_IDS.map((id, i) => [id, queueCountList[i]!])) as Record<OrderQueueId, number>;

  const statusCounts = Object.fromEntries(orderStatusEnum.options.map((s) => [s, 0])) as Record<OrderStatus, number>;
  for (const group of statusGroups) statusCounts[group.status] = group._count;
  const historyStatusCounts = Object.fromEntries(orderStatusEnum.options.map((s) => [s, 0])) as Record<OrderStatus, number>;
  for (const group of historyGroups) historyStatusCounts[group.status] = group._count;

  return {
    todayOrders: today.metrics.orders_placed!.value,
    todayRevenue: today.metrics.realised_net_sales!.value,
    pending,
    needsAttention,
    followUpDue,
    cancelledButPaidCount,
    statusCounts,
    historyStatusCounts,
    queueCounts,
    returnRequestsPending,
  };
}

/** Same filters as listOrders (via buildOrderWhere) but unpaginated — admins export a whole filtered
 * range at once (e.g. a month, for courier/accounting handoff), not just the current page. */
export async function exportOrdersCsv(query: OrderListQuery): Promise<string> {
  const where = buildOrderWhere(query, await orderWhereContext());
  const orders = await prisma.order.findMany({ where, orderBy: buildOrderOrderBy(query) });
  // The store's own fields come last, one column each, under their own names.
  const ownColumns = (await getOwnFields()).fields.filter((f) => f.place === "orders" && !f.hidden);
  const ownFields = ownColumns.length ? await ownFieldsOf("orders", orders.map((o) => o.id)) : new Map<string, never>();

  const header = [
    "orderNumber",
    "customerName",
    "customerPhone",
    "customerEmail",
    "status",
    "paymentMethod",
    "paymentStatus",
    "subtotal",
    "discount",
    "shippingFee",
    "priceAdjustment",
    "total",
    "shippingDivision",
    "shippingDistrict",
    "shippingArea",
    "shippingAddressLine",
    "trackingNumber",
    "carrier",
    "createdAt",
    ...ownColumns.map((f) => f.name),
  ];

  const rows = orders.map((o) => [
    o.orderNumber,
    o.customerName,
    o.customerPhone,
    o.customerEmail ?? "",
    o.status,
    o.paymentMethod,
    o.paymentStatus,
    o.subtotal,
    o.discount,
    o.shippingFee,
    o.priceAdjustment,
    o.total,
    o.shippingDivision,
    o.shippingDistrict,
    o.shippingArea,
    o.shippingAddressLine,
    o.trackingNumber ?? "",
    o.carrier ?? "",
    o.createdAt.toISOString(),
    ...ownColumns.map((f) => {
      const held = ownFields.get(o.id)?.find((v) => v.id === f.id);
      if (!held) return "";
      // numbers and dates as a spreadsheet reads them, the rest as staff do
      return f.type === "number" ? Number(held.value) : f.type === "date" ? held.value : held.text;
    }),
  ]);

  return [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\n");
}

/** Steadfast exposes no per-order fee, only a merchant wallet balance (providers/courier/steadfast.ts) — this is
 * an admin-entered estimate of their return-leg fee (StoreSetting.courierReturnFeeDhaka/
 * OutsideDhaka), zone-matched the same way shippingFee is at checkout. Only called from the two
 * places that actually log a CourierLossEvent, not on every order lookup. */
export async function getCourierReturnFee(shippingDistrict: string, shippingDivision?: string): Promise<number> {
  const settings = await getSettings();
  // Zone-matched by the same shipping-zone configuration that priced the delivery (no hard-coded geography): the
  // estimate for the seeded "inside Dhaka district" zone, else the outside estimate.
  const zone = resolveZone(await loadShippingZones(await getCurrency()), { district: shippingDistrict, division: shippingDivision });
  return zone?.key === LEGACY_ZONE_KEYS.insideDhaka ? Number(settings.courierReturnFeeDhaka) : Number(settings.courierReturnFeeOutsideDhaka);
}

type OrderWithHistory = Prisma.OrderGetPayload<{ include: typeof include }>;

/** What a committed transition did — handed to runTransitionSideEffects once the transaction is over. */
export interface OrderTransitionOutcome {
  order: OrderWithHistory;
  previousStatus: OrderStatus;
  previousPaymentStatus: PaymentStatus;
  rule: OrderTransitionRule;
  /** False for a same-status call (a no-op apart from an optional note). */
  changed: boolean;
  /** Variants whose stock went from 0 to positive (back-in-stock emails). */
  replenished: string[];
  /** Variants whose stock the transition moved (notifyStockMoved: fill-to-order products sharing them refresh). */
  stockMoved: string[];
}

/** The order state machine (docs/ORDER_STATE_MACHINE.md) — the ONLY code that changes Order.status after an order
 * exists. Runs inside the caller's transaction: row-locks the order, validates `from → to` against the shared
 * matrix using the *locked* status (so concurrent transitions serialise and the loser sees the winner's result),
 * applies the stock/payment/courier-loss effects the matrix declares, and writes the status + timeline row.
 * Messages and loyalty points are post-commit (runTransitionSideEffects). */
export async function applyOrderTransition(
  tx: Prisma.TransactionClient,
  orderId: string,
  input: UpdateOrderStatusInput,
  /** `quietNoop`: an automated source (courier webhook / sync) — a same-status call leaves no timeline entry, so a
   * duplicate or late provider push never adds noise (Phase 9). */
  /** `deferShippedSms`: a booking under shippedSmsTrigger = HANDOVER — the "shipped" SMS waits for the handover scan
   * (Order Operations phase 4; the order is flagged and the scan sends it). */
  /** `noCustomerSms`: the scanner's receipt of a refused parcel (owner decision D3) — the customer sent it back
   * themselves, so a "cancelled" SMS would only confuse them. Everything else the transition does still happens. */
  actor: { adminId?: string | null; quietNoop?: boolean; deferShippedSms?: boolean; noCustomerSms?: boolean } = {},
): Promise<OrderTransitionOutcome> {
  const [locked] = await tx.$queryRaw<
    Array<{
      status: OrderStatus;
      paymentStatus: PaymentStatus;
      paymentMethod: string;
      courierConsignmentId: string | null;
      deletedAt: Date | null;
      shippingDistrict: string;
      couponId: string | null;
      couponReleasedAt: Date | null;
    }>
  >`
    SELECT status, "paymentStatus", "paymentMethod", "courierConsignmentId", "deletedAt", "shippingDistrict", "couponId", "couponReleasedAt"
    FROM "Order" WHERE id = ${orderId} FOR UPDATE
  `;
  if (!locked) throw AppError.notFound("Order not found");
  if (locked.deletedAt) throw AppError.badRequest("Restore this order before making changes");

  const from = locked.status;
  const to = input.status;
  const rule = getOrderTransition(from, to);
  if (!rule) throw AppError.badRequest(describeRefusedTransition(from, to));
  // DR-8: the T3 correction (SHIPPED → PACKED) undoes a fact, so it needs a reason — checked here against the locked
  // status, because the request schema can't know where the order is now. (Cancel reasons: the schema, D22.)
  if (transitionNeedsReason(from, to) === "correction" && transitionReasonMissing(from, to, input.note)) {
    throw AppError.badRequest("Give a reason for moving this order back to Packed", { code: "REASON_REQUIRED" });
  }

  const base = { previousStatus: from, previousPaymentStatus: locked.paymentStatus, rule };

  // Same status: nothing happens — no stock, SMS, points or courier loss (so a re-applied bulk action or a
  // double-clicked button is harmless). A note still lands on the timeline so admins can annotate.
  if (from === to) {
    const order = input.note && !actor.quietNoop
      ? await tx.order.update({
          where: { id: orderId },
          data: { statusHistory: { create: { status: to, note: input.note, changedByAdminId: actor.adminId ?? null } } },
          include,
        })
      : await tx.order.findUniqueOrThrow({ where: { id: orderId }, include });
    return { ...base, order, changed: false, replenished: [], stockMoved: [] };
  }

  if (rule.requiresRecordedRefund && locked.paymentStatus !== "REFUNDED") {
    throw AppError.badRequest("Record the refund first (Payments → Record refund) — an order is marked refunded only once money has actually gone back");
  }

  let replenished: string[] = [];
  // A held order: confirming ends the hold and takes its stock back, cancelling ends it, anything else is refused.
  let stockMoved: string[] = await holdTransitionEffect(tx, orderId, to, actor.adminId);
  if (rule.stock === "release") {
    const result = await releaseOrderLines(tx, orderId, "release", { adminId: actor.adminId, note: "Stock released — order cancelled" });
    replenished = result.replenished;
    stockMoved = [...stockMoved, ...result.released.map((r) => r.variantId)];
  } else if (rule.stock === "return") {
    // A return is a decision; its units become stock only when the parcel is received (receiveReturnedParcel).
    await recordReturnDecision(tx, orderId);
  }

  if (rule.courierLoss && locked.courierConsignmentId) {
    const amount = await getCourierReturnFee(locked.shippingDistrict);
    await tx.courierLossEvent.create({ data: { orderId, amount, reason: "CANCELLED_POST_BOOKING" } });
  }

  // D7: a cancellation before shipping gives the coupon use back — once, recorded on the order (couponReleasedAt), so the
  // redemption predicate and Coupon.usedCount agree. After shipping the use stands.
  const releaseCoupon = rule.releasesCouponUsage && locked.couponId !== null && locked.couponReleasedAt === null;
  if (releaseCoupon) {
    await tx.$executeRaw`UPDATE "Coupon" SET "usedCount" = GREATEST("usedCount" - 1, 0) WHERE id = ${locked.couponId}`;
  }

  // D1: Cash on Delivery money is collected by the courier at the door — delivery is the collection point. The payment
  // ledger records a COD settlement of the balance due and derives the status (docs/PAYMENT_LEDGER.md §6).
  if (rule.codCollected && locked.paymentMethod === "COD") await recordCodCollection(tx, orderId, actor);

  const order = await tx.order.update({
    where: { id: orderId },
    data: {
      status: to,
      ...(releaseCoupon ? { couponReleasedAt: new Date() } : {}),
      // Leaving PENDING means the confirmation call resolved — an outstanding follow-up hold is stale. Moving *to*
      // PENDING leaves it alone; only the explicit hold action sets it.
      followUpAt: to === "PENDING" ? undefined : null,
      statusHistory: { create: { status: to, note: input.note ?? null, changedByAdminId: actor.adminId ?? null } },
    },
    include,
  });

  // D8 loyalty points are business truth: awarded / reversed IN this transaction (Phase 8), never after it.
  if (rule.awardPoints && order.customerId) await awardDeliveryPoints(tx, order.customerId, order.id, loyaltyBase(order, await getCurrency()));
  if (rule.reversesPoints && order.customerId) await reverseDeliveryPoints(tx, order.customerId, order.id, 1);

  // A website order delivered: report the real outcome to the connected ad platforms (lib/ad-signals/delivered.ts).
  await recordOutboxEvents(tx as AppTransactionClient, await deliveredSignalIntents(tx, orderId, from, to));

  // The customer's status SMS: an outbox intent committed with the transition, keyed by the history row just written.
  const deferSms = rule.customerSms === "SHIPPED" && actor.deferShippedSms;
  if (deferSms) await tx.order.update({ where: { id: orderId }, data: { shippedSmsDeferred: true } });
  if (rule.customerSms && !deferSms && !actor.noCustomerSms) {
    const historyId = order.statusHistory.at(-1)!.id;
    await recordOutboxEvents(tx as AppTransactionClient, [
      {
        eventType: "order.status_changed.v1",
        consumer: "customer-order-sms",
        eventKey: `status:${historyId}`,
        aggregateType: "Order",
        aggregateId: orderId,
        payload: { orderId, touchpoint: rule.customerSms as CustomerTouchpoint },
      },
    ]);
  }
  // Meta's Purchase: sent when an order is taken, not when it is placed (lib/meta/confirmed-purchase.ts).
  if (isConfirmation(from, to)) await recordOutboxEvents(tx as AppTransactionClient, await confirmedPurchaseIntents(tx as AppTransactionClient, orderId, new Date()));
  // Rules (modules/automation) waiting for this status run after the transition commits.
  await recordOutboxEvents(tx as AppTransactionClient, await automationIntents(tx as AppTransactionClient, { orderId, trigger: "STATUS", statusTo: to, historyId: order.statusHistory.at(-1)!.id }));
  return { ...base, order, changed: true, replenished, stockMoved };
}

/** Best-effort post-commit effects of a transition: admin alerts and back-in-stock emails. The customer SMS and loyalty
 * points are NOT here any more — the SMS is an outbox intent and the points are written inside the transition's
 * transaction (Phase 8), so neither can be lost after the transition commits. */
export async function runTransitionSideEffects(outcome: OrderTransitionOutcome) {
  const { order, rule, changed, previousPaymentStatus } = outcome;
  if (!changed) return;

  // Money-risk alerts: the payment was already collected, and nothing here sends it back.
  if (rule.alertIfPaid && MONEY_HELD_PAYMENT_STATUSES.includes(previousPaymentStatus)) {
    notify({
      type: rule.alertIfPaid,
      title: rule.alertIfPaid === "order.cancelled_but_paid" ? `Cancelled but paid: ${order.orderNumber}` : `Returned — refund may be owed: ${order.orderNumber}`,
      body: `${order.customerName} · ${formatMoney(Number(order.total), await getCurrency())} — refund may be owed`,
      link: `/admin/orders/${order.id}`,
    });
  }

  notifyReplenished(outcome.replenished);
  notifyStockMoved(outcome.stockMoved);
}

/** settleCourierCollected after the change it follows has committed — a failure is logged, never undoes that change. */
async function settleCollectedQuietly(orderId: string) {
  await settleCourierCollected(orderId).catch((err) => captureError(err, { msg: `[ledger] courier collection for order ${orderId} not settled:` }));
}

/** The one command every status change goes through (admin picker, bulk, courier, returns): its own transaction +
 * post-commit side effects. Throws 400 for a transition the matrix doesn't allow. */
export async function updateOrderStatus(id: string, input: UpdateOrderStatusInput, changedByAdminId?: string, opts: { quietNoop?: boolean; deferShippedSms?: boolean } = {}) {
  return (await changeOrderStatus(id, input, changedByAdminId, opts)).order;
}

/** `updateOrderStatus`, also saying whether the locked transition actually changed the status (`false`: a same-status
 * no-op — e.g. a duplicate courier webhook that lost the race), so a caller's own follow-up can run exactly once. */
export async function changeOrderStatus(id: string, input: UpdateOrderStatusInput, changedByAdminId?: string, opts: { quietNoop?: boolean; deferShippedSms?: boolean } = {}) {
  const outcome = await prisma.$transaction((tx) => applyOrderTransition(tx, id, input, { adminId: changedByAdminId, quietNoop: opts.quietNoop, deferShippedSms: opts.deferShippedSms }));
  await runTransitionSideEffects(outcome);
  // A refused parcel now back: what the rider collected becomes its return charge (PAYMENT_LEDGER §5b) — Steadfast's
  // reported figure, or a payout that already paid for the parcel before it was marked returned (the webhook often
  // reports no amount on a partial delivery). settleCourierCollected finds neither → it does nothing.
  if (outcome.changed && outcome.order.status === "RETURNED") await settleCollectedQuietly(id);
  const items = await attachLiveItemInfo(outcome.order.items, { requireAvailable: false });
  return { order: { ...outcome.order, items }, changed: outcome.changed };
}

const ORDER_DETAIL_FIELD_LABELS = {
  customerName: "Name",
  customerPhone: "Phone",
  altPhone: "Alt phone",
  shippingDivision: "Division",
  shippingDistrict: "District",
  shippingArea: "Area",
  shippingAddressLine: "Address",
} satisfies Partial<Record<keyof UpdateOrderDetailsInput, string>>;

/** Builds a single human-readable diff string ("Name: "X" -> "Y"; Phone: ...") for whichever
 * customer/shipping fields this particular updateOrderDetails call actually changed, or null if
 * none of those six fields were part of the request (e.g. a tracking-number- or admin-notes-only
 * save). Who made the change is already captured by OrderStatusHistory.changedByAdmin — no need to
 * repeat it in the text. */
function buildOrderDetailsDiffNote(
  existing: Pick<
    Awaited<ReturnType<typeof getOrderById>>,
    "customerName" | "customerPhone" | "altPhone" | "shippingDivision" | "shippingDistrict" | "shippingArea" | "shippingAddressLine"
  >,
  input: UpdateOrderDetailsInput,
): string | null {
  const changes: string[] = [];
  for (const key of Object.keys(ORDER_DETAIL_FIELD_LABELS) as Array<keyof typeof ORDER_DETAIL_FIELD_LABELS>) {
    const nextValue = input[key];
    if (nextValue !== undefined && nextValue !== existing[key]) {
      changes.push(`${ORDER_DETAIL_FIELD_LABELS[key]}: "${existing[key]}" -> "${nextValue}"`);
    }
  }
  return changes.length ? `Order details updated — ${changes.join("; ")}` : null;
}

export async function updateOrderDetails(id: string, input: UpdateOrderDetailsInput, changedByAdminId?: string) {
  const existing = await getOrderById(id);
  if (existing.deletedAt) throw AppError.badRequest("Restore this order before making changes");

  const diffNote = buildOrderDetailsDiffNote(existing, input);
  // A finished order is a record: its customer details stay as they were (corrections go through refunds, returns and
  // the other authorized workflows, which keep their own trail).
  if (diffNote && (await isOrderFinished(id))) {
    throw new AppError(409, "This order is finished and in Order history — its customer details can't be changed", { code: "ORDER_FINISHED" });
  }
  // Steadfast's parcel was booked with the name/phone/address of that moment and it has no API to edit a consignment.
  // A wrong number on a shipped parcel is exactly when the correction matters most (owner, 2026-11-25), so the change is
  // saved anyway and the order is flagged "tell the courier" (courierUpdateNeeded) until staff mark it done. Same for the
  // parcel note (Steadfast keeps the one sent at booking, courierNoteSent).
  const noteChanged = input.courierNote !== undefined && (input.courierNote ?? null) !== (existing.courierNote ?? null);
  const booked = Boolean(existing.courierConsignmentId);
  const courierNote = booked && (diffNote || noteChanged)
    ? [existing.courierUpdateNeeded ? existing.courierUpdateNote : null, diffNote?.replace(/^Order details updated — /, ""), noteChanged ? `Note: "${input.courierNote ?? ""}"` : null]
        .filter(Boolean)
        .join("; ")
    : null;
  // What the panel must show once it is done (courier-bridge.service.ts): Steadfast's own edit push then clears the flag.
  const changedField = (k: keyof UpdateOrderDetailsInput & keyof typeof existing) => input[k] !== undefined && input[k] !== existing[k];
  const courierExpect = courierNote
    ? mergeExpectation(existing.courierUpdateNeeded ? existing.courierUpdateExpect : null, {
        ...(changedField("customerPhone") ? { phone: input.customerPhone! } : {}),
        ...(changedField("customerName") ? { name: true as const } : {}),
        ...((["shippingDivision", "shippingDistrict", "shippingArea", "shippingAddressLine"] as const).some(changedField) ? { address: true as const } : {}),
        ...(noteChanged ? { note: true as const } : {}),
        // Steadfast's edit push never names the alternative phone: that part stays for a person to tick.
        ...(changedField("altPhone") ? { manual: true as const } : {}),
      })
    : null;

  // A new phone number: the unanswered-call count starts again (Order Operations phase 3).
  const phoneChanged = input.customerPhone !== undefined && input.customerPhone !== existing.customerPhone;
  // A guest's order follows the corrected number to that number's customer (delivery score, history, reports); an order
  // placed from a real account stays with the account.
  let customerId: string | null | undefined;
  if (phoneChanged && existing.customerId) {
    const current = await prisma.customer.findUnique({ where: { id: existing.customerId }, select: { passwordHash: true, googleId: true, phoneVerifiedAt: true } });
    if (!current || isUnclaimedPlaceholder(current)) {
      customerId = await findOrCreateGuestCustomer(input.customerName ?? existing.customerName, existing.customerEmail ?? null, input.customerPhone!);
    }
  }
  // The status SMS the customer already got went to the wrong number: send the current one again to the right one.
  const resendTouchpoint: CustomerTouchpoint | null = !phoneChanged
    ? null
    : existing.status === "SHIPPED"
      ? "SHIPPED"
      : (["CONFIRMED", "PROCESSING", "PACKED"] as string[]).includes(existing.status)
        ? "CONFIRMED"
        : null;

  return prisma.$transaction(async (tx) => {
    const updated = await tx.order.update({
      where: { id },
      data: {
        ...input,
        ...(customerId ? { customer: { connect: { id: customerId } } } : {}),
        ...(phoneChanged ? phoneChangedConfirmationData(existing.confirmationEscalationReason ?? null) : {}),
        ...(courierNote
          ? { courierUpdateNeeded: true, courierUpdateNote: courierNote.slice(0, 1000), courierUpdateAt: new Date(), courierUpdateExpect: courierExpect as unknown as Prisma.InputJsonValue }
          : {}),
        ...(diffNote
          ? { statusHistory: { create: { status: existing.status, note: booked ? `${diffNote} — tell the courier` : diffNote, changedByAdminId: changedByAdminId ?? null } } }
          : {}),
      },
      include,
    });
    if (resendTouchpoint) {
      await recordOutboxEvents(tx as AppTransactionClient, [
        {
          eventType: "order.status_changed.v1",
          consumer: "customer-order-sms",
          eventKey: `phone-change:${id}:${input.customerPhone}:${Date.now()}`,
          aggregateType: "Order",
          aggregateId: id,
          payload: { orderId: id, touchpoint: resendTouchpoint },
        },
      ]);
    }
    return updated;
  });
}

/** Staff told the courier about the changed details (Steadfast panel or support): the flag goes, the change stays. */
export async function markCourierUpdateDone(id: string, changedByAdminId?: string) {
  const existing = await getOrderById(id);
  if (!existing.courierUpdateNeeded) return existing;
  return prisma.order.update({
    where: { id },
    data: {
      courierUpdateNeeded: false,
      courierUpdateExpect: Prisma.DbNull,
      statusHistory: { create: { status: existing.status, note: `Courier told about the change: ${existing.courierUpdateNote ?? ""}`.trim(), changedByAdminId: changedByAdminId ?? null } },
    },
    include,
  });
}


/** Records the outcome of a confirmation call that was neither a clear yes nor a clear no — sets a
 * follow-up time and bumps the lifetime call-attempt counter, but deliberately does NOT touch
 * `status` (stays PENDING); only orders currently PENDING are eligible, so an order that's already
 * CONFIRMED/CANCELLED/etc. can't accidentally be shoved back into the callback queue. */
export async function holdOrderForFollowUp(id: string, input: HoldOrderInput, changedByAdminId?: string) {
  const existing = await getOrderById(id);
  if (existing.deletedAt) throw AppError.badRequest("Restore this order before making changes");
  if (existing.status !== "PENDING") {
    throw AppError.badRequest("Only pending orders can be put on a follow-up hold");
  }

  // Display only, in the store timezone (Phase 7); followUpAt itself is stored and compared as an absolute UTC instant.
  const followUp = formatDateTime(input.followUpAt, await getTimezone());
  const note = input.note ? `On hold — follow up ${followUp}: ${input.note}` : `On hold — follow up ${followUp}`;

  return prisma.order.update({
    where: { id },
    data: {
      followUpAt: input.followUpAt,
      callAttempts: { increment: 1 },
      // The same call in the confirmation history (phase 3): a callback the customer asked for.
      confirmationAttempts: { create: holdAttemptData(changedByAdminId, input.followUpAt, input.note) },
      statusHistory: { create: { status: existing.status, note, changedByAdminId: changedByAdminId ?? null } },
    },
    include,
  });
}

/** Undoes an accidental/stale hold without touching status or callAttempts — e.g. an admin picked
 * the wrong follow-up time, or the call actually happened right after clicking Hold. No-ops
 * (returns the order unchanged) if there's no hold to clear. */
export async function clearOrderHold(id: string, changedByAdminId?: string) {
  const existing = await getOrderById(id);
  if (existing.deletedAt) throw AppError.badRequest("Restore this order before making changes");
  if (!existing.followUpAt) return existing;

  return prisma.order.update({
    where: { id },
    data: {
      followUpAt: null,
      statusHistory: { create: { status: existing.status, note: "Follow-up hold cleared", changedByAdminId: changedByAdminId ?? null } },
    },
    include,
  });
}



/** Lets an admin nudge the order total up or down during the confirmation call (a negotiated
 * discount, a remote-area surcharge) — replaces whatever priceAdjustment was already set, it isn't
 * additive, so re-saving the same value is a no-op. Blocked once a courier is booked, since
 * Steadfast's COD amount is fixed to `total` at that point (see hasUsableAddress's neighbor in
 * courier.service.ts), and on terminal orders where the sale is already settled. */
export async function adjustOrderPrice(id: string, input: AdjustOrderPriceInput, changedByAdminId?: string, opts: { checkOnly?: boolean } = {}) {
  const existing = await getOrderById(id);
  if (existing.deletedAt) throw AppError.badRequest("Restore this order before making changes");
  if (PRICE_ADJUSTMENT_LOCKED_STATUSES.includes(existing.status)) {
    throw AppError.badRequest(`Cannot adjust price on an order that is ${existing.status.toLowerCase()}`);
  }
  if (existing.courierConsignmentId) {
    throw AppError.badRequest("Cannot adjust price after a courier has been booked — unlink the booking first");
  }

  const previousAdjustment = Number(existing.priceAdjustment);
  if (previousAdjustment === input.priceAdjustment) return existing;
  // PL-7 (docs/PAYMENT_LEDGER.md): once money was received, the total it was received against is frozen — a correction
  // after payment is a refund, never a silent change to what "paid" means.
  if (existing.payment.paid > 0) {
    throw new AppError(409, "This order already has a payment recorded — record a refund instead of adjusting its total", { code: "ORDER_ALREADY_PAID" });
  }

  // The one totals formula, fed ONLY by this order's own immutable snapshot (PRICING_INVARIANTS §9) — never the live
  // coupon, flash sale, product price or tax setting. Whether shipping was charged is itself a snapshot
  // (shippingWaived, backfilled from each old order's own arithmetic).
  if (existing.shippingWaived === null) {
    throw AppError.conflict("This order's pricing snapshot is incomplete (shipping waiver unknown) — it can't be adjusted automatically");
  }
  const cur = await getCurrency();
  const m = (v: unknown) => fromMajor(String(v ?? 0), cur);
  const bundle = m(existing.bundleDiscount);
  const totals = computeOrderTotals({
    subtotal: m(existing.subtotal),
    bundleDiscount: bundle,
    // Pre-Phase-2 orders have no couponDiscount snapshot: derive it exactly in minor units (Phase 11, F-20 — never floats).
    couponDiscount: existing.couponDiscount != null ? m(existing.couponDiscount) : clampNonNegative(subtract(m(existing.discount), bundle)),
    shippingCharged: existing.shippingWaived ? m(0) : m(existing.shippingFee),
    taxAdded: existing.taxMode === "EXCLUSIVE" ? m(existing.taxAmount) : m(0),
    priceAdjustment: fromMajor(String(input.priceAdjustment), cur),
  });
  if (totals.negative) throw AppError.badRequest("Total cannot be negative");
  const newTotal = toMajor(totals.total);
  // ERP OS W4: the same checks before a price cut is sent for approval, so staff are never told "sent" for an order that
  // can't take it.
  if (opts.checkOnly) return existing;

  const note =
    `Price adjustment: ${formatMoney(previousAdjustment, cur)} -> ${formatMoney(input.priceAdjustment, cur)} (total ${formatMoney(Number(existing.total), cur)} -> ${formatMoney(newTotal, cur)})` +
    (input.note ? ` — ${input.note}` : "");

  return prisma.$transaction(async (tx) => {
    // Re-checked under the row lock: a payment recorded between the read above and this write must win.
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${id} FOR UPDATE`;
    const paidRows = await tx.payment.count({ where: { orderId: id, status: "SUCCEEDED", purpose: "ORDER", amount: { gt: 0 } } });
    if (paidRows > 0) {
      throw new AppError(409, "This order already has a payment recorded — record a refund instead of adjusting its total", { code: "ORDER_ALREADY_PAID" });
    }
    return tx.order.update({
      where: { id },
      data: {
        priceAdjustment: input.priceAdjustment,
        total: newTotal,
        statusHistory: { create: { status: existing.status, note, changedByAdminId: changedByAdminId ?? null } },
      },
      include,
    });
  });
}

// markOrderPaid, markOrderFailed, isOrderPaid, and setPaymentSessionKey used to live here — they're
// superseded by settlePaymentSession/markPaymentSessionFailed/isPaymentSessionSettled/
// startPaymentSession/initiatePendingPayment in payments/payment.service.ts, which operate on
// PaymentSession (an order can now have more than one payment attempt, or none at all until
// settlement) rather than directly on Order's deprecated paymentSessionKey/paymentTransactionId
// fields. cancelUnstartedOrder (restocked+cancelled an Order whose payment session failed to start)
// used to live here too — no longer reachable now that a digital-payment checkout never creates an
// Order before settlement in the first place (see order.controller.ts's create).

/** Soft-deletes an order (OWNER-only, see order.routes.ts) — hides it from every default query but never
 * physically removes the row, since it's a financial/audit record. A pre-shipment order still holds its stock
 * reservation, so its outstanding units are released (CANCELLATION); an order whose goods already left
 * (shipped/delivered/closed) changes no stock — trashing is record-keeping, not a return. Idempotent per line
 * (inventory.service releaseOrderLines), so an already-cancelled or already-returned order puts nothing back. */
export async function deleteOrder(orderId: string, adminId: string) {
  const { order, replenished, moved } = await prisma.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<Array<{ status: OrderStatus; deletedAt: Date | null }>>`
      SELECT status, "deletedAt" FROM "Order" WHERE id = ${orderId} FOR UPDATE
    `;
    if (!locked) throw AppError.notFound("Order not found");
    if (locked.deletedAt) return { order: await tx.order.findUniqueOrThrow({ where: { id: orderId }, include }), replenished: [] as string[], moved: [] as string[] };

    let released: string[] = [];
    let moved: string[] = [];
    // A hold ends with the trash; units it already gave back stay with the shelf (the release below finds them done).
    await endHoldInTx(tx, orderId, "TRASHED", adminId);
    if (PRE_SHIPMENT_STATUSES.includes(locked.status)) {
      const result = await releaseOrderLines(tx, orderId, "release", { adminId, note: "Stock released — order moved to Trash" });
      released = result.replenished;
      moved = result.released.map((r) => r.variantId);
    }
    const updated = await tx.order.update({ where: { id: orderId }, data: { deletedAt: new Date(), deletedByAdminId: adminId }, include });
    return { order: updated, replenished: released, moved };
  });
  notifyReplenished(replenished);
  notifyStockMoved(moved);
  return order;
}

/** Resolves a PARTIALLY_DELIVERED order (Steadfast reported "partial_delivered" — the customer
 * accepted only some of the parcel) by having an admin declare how many units of each line item
 * actually came back; anything not listed (or listed as 0) is assumed kept by the customer.
 * Restocks exactly those units (capped at what is still outstanding for the line) and logs a
 * PARTIAL_RETURN CourierLossEvent if anything came back — the return leg cost the same courier round
 * trip as a full cancellation. Status deliberately stays PARTIALLY_DELIVERED afterward (never
 * rewritten to DELIVERED): the exact COD amount actually collected on a partial delivery isn't
 * knowable from Steadfast's API, so `total`/delivery-points/the DELIVERED SMS are all intentionally
 * left untouched rather than guessed at — this only fixes the stock-accuracy gap, not the order's
 * financial record. */
export async function reconcilePartialDelivery(orderId: string, input: ReconcilePartialDeliveryInput, adminId: string) {
  const currency = await getCurrency();
  const courierReturnFee = await getCourierReturnFee((await prisma.order.findUnique({ where: { id: orderId }, select: { shippingDistrict: true } }))?.shippingDistrict ?? "");
  const { order, keptNothing } = await prisma.$transaction((tx) => reconcilePartialDeliveryInTx(tx, orderId, input, adminId, { currency, courierReturnFee }));
  // The customer kept nothing: the order is returned (T7 — the return is already recorded, so it adds none; points reverse).
  // The Returned move also settles what Steadfast reported the rider collected as the return charge (§5b).
  if (keptNothing) {
    await changeOrderStatus(orderId, { status: "RETURNED", note: "Partial delivery reconciled — the customer kept nothing, order returned" }, adminId);
    return getOrderById(orderId);
  }
  return order;
}

/** The body of reconcilePartialDelivery, in the caller's transaction (the scanner's receipt runs it with the inspection,
 * scan-receive.service). Locks the order and re-reads it under the lock. Does NOT move a kept-nothing order to Returned —
 * the caller does (`keptNothing`), inside or after its transaction. `courierReturnFee`: read before the transaction. */
export async function reconcilePartialDeliveryInTx(
  tx: Prisma.TransactionClient,
  orderId: string,
  input: ReconcilePartialDeliveryInput,
  adminId: string,
  ctx: { currency: string; courierReturnFee: Prisma.Decimal | number | string },
) {
  // Row lock + re-check: two admins reconciling at once must not both count the return.
  await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
  const existing = await tx.order.findUnique({ where: { id: orderId }, include });
  if (!existing) throw AppError.notFound("Order not found");
  if (existing.deletedAt) throw AppError.badRequest("Restore this order before making changes");
  if (existing.status !== "PARTIALLY_DELIVERED") {
    throw AppError.badRequest("Only a partially-delivered order can be reconciled");
  }
  if (existing.partialDeliveryReconciledAt) {
    throw AppError.conflict("This order has already been reconciled");
  }

  const itemById = new Map(existing.items.map((item) => [item.id, item]));
  for (const entry of input.items) {
    const item = itemById.get(entry.orderItemId);
    if (!item) throw AppError.badRequest(`Order item ${entry.orderItemId} does not belong to this order`);
    if (entry.returnedQuantity > item.quantity) {
      throw AppError.badRequest(
        `Returned quantity for ${item.productNameSnapshot} cannot exceed the ordered quantity (${item.quantity})`,
      );
    }
    if ((entry.damaged ?? 0) > entry.returnedQuantity) throw AppError.badRequest("Damaged can't be more than what came back");
  }
  if (new Set(input.items.map((e) => e.orderItemId)).size !== input.items.length) throw AppError.badRequest("Each item can be listed once");
  // Owner decision M2: what the customer kept is decided now; the condition of what came back is judged when the parcel is
  // received and inspected (receiveReturnedParcel), never here.
  if (input.items.some((e) => (e.damaged ?? 0) > 0)) {
    throw new AppError(400, "Record damaged units when the parcel is received back, not at reconciliation", { code: "DAMAGE_AT_RECEIPT" });
  }

  const returnedEntries = input.items.filter((entry) => entry.returnedQuantity > 0);
  const courierLossFee = returnedEntries.length > 0 ? ctx.courierReturnFee : null;
  // What came back is valued exactly like an item-level return (the order's own allocated pricing), so the payment
  // position charges only what the customer kept (PAYMENT_LEDGER §5c). Nothing is restocked or written off yet.
  const returnLines = returnedEntries.length
    ? valueItemReturn(existing, { items: returnedEntries.map((e) => ({ orderItemId: e.orderItemId, quantity: e.returnedQuantity, restock: true })) }, ctx.currency).map(
        (l) => ({ ...l, restocked: 0, writtenOff: 0 }),
      )
    : [];
  const returnedByItem = new Map(returnedEntries.map((e) => [e.orderItemId, e.returnedQuantity]));
  const keptNothing = existing.items.every((item) => (returnedByItem.get(item.id) ?? 0) >= item.quantity);

  if (returnedEntries.length) {
    await recordReturnDecision(tx, orderId, returnedEntries.map((entry) => ({ orderItemId: entry.orderItemId, quantity: entry.returnedQuantity })));
  }

  if (courierLossFee !== null) {
    await tx.courierLossEvent.create({ data: { orderId, amount: courierLossFee, reason: "PARTIAL_RETURN" } });
  }

  const note = returnedEntries.length
    ? `Partial delivery reconciled — ${returnedEntries.length} item(s) returned; they go back into stock when the parcel is received`
    : "Partial delivery reconciled — customer kept the full shipment";

  // Gives the returned portion its own visible record in the same Return Requests list an admin
  // already checks for customer-initiated returns, rather than leaving it discoverable only by
  // reading this order's status history. Auto-approved (not PENDING): there's no review decision left
  // to make, just a paper trail of what the customer sent back and why — the stock waits for the
  // parcel. Skipped for the rare pre-findOrCreateGuestCustomer order with no linked
  // Customer, since ReturnRequest.customerId is required.
  if (returnedEntries.length > 0 && existing.customerId) {
    const itemLines = returnedEntries.map((entry) => {
      const item = itemById.get(entry.orderItemId)!;
      return `${item.productNameSnapshot}${formatVariantSuffix(item.sizeSnapshot, item.colorSnapshot)} x${entry.returnedQuantity}`;
    });
    await tx.returnRequest.create({
      data: {
        orderId,
        customerId: existing.customerId,
        type: "RETURN",
        reason: PARTIAL_DELIVERY_RETURN_REASON,
        note: itemLines.join(", "),
        status: "APPROVED",
        reviewedAt: new Date(),
        reviewedByAdminId: adminId,
        lines: returnLines as unknown as Prisma.InputJsonValue,
      },
    });
  }

  const order = await tx.order.update({
    where: { id: orderId },
    data: {
      partialDeliveryReconciledAt: new Date(),
      statusHistory: { create: { status: "PARTIALLY_DELIVERED", note, changedByAdminId: adminId } },
    },
    include,
  });
  // What is due just dropped by the returned items' value: money recorded before reconciling (the rider's partial
  // collection) may now cover the order, so the stored payment status follows the ledger (live 10CMBC, 2026-11-10).
  await refreshPaymentStatus(tx, orderId, ctx.currency);
  return { order: await tx.order.findUniqueOrThrow({ where: { id: orderId }, include }), keptNothing };
}

/**
 * Parcels on their way back, for Home (blueprint P1.5, owner decision Q-B): #96's parcel queues counted — coming back,
 * past the store's returnNotBackDays (the one follow-up deadline), and back in hand waiting for inspection. The lists
 * themselves are Orders › Coming back / Return overdue / To inspect.
 */
export async function parcelReturnSummary(now: Date = new Date()) {
  const ctx = await orderWhereContext(now);
  const count = (q: "comingBack" | "returnOverdue" | "inspectionPending") => prisma.order.count({ where: { deletedAt: null, ...parcelQueueWhere(q, ctx.now, ctx.parcel) } });
  const [comingBack, returnOverdue, inspectionPending] = await Promise.all([count("comingBack"), count("returnOverdue"), count("inspectionPending")]);
  return { comingBack, returnOverdue, inspectionPending, returnNotBackDays: ctx.parcel.returnNotBackDays };
}

/** Order statuses whose customer return (OrderItem.returnedQuantity) can be waiting at the courier or the door. */
const RETURN_RECEIPT_STATUSES: OrderStatus[] = ["DELIVERED", "PARTIALLY_DELIVERED", "RETURNED", "REFUNDED"];

/** A parcel is physically back at the shop and has been inspected: its units go back into stock now — never at the
 * decision before it (inventory recovery F-d, owner decision M2). Two kinds of parcel: one cancelled after it shipped
 * (every unit not yet put back is outstanding), and a customer return already decided — approved, reconciled, recorded, or
 * the order marked Returned (the units counted in `returnedQuantity` and not yet restocked are outstanding). `lines`
 * limits it to what actually came back (omitted = everything outstanding). Idempotent per order line (releaseOrderLines'
 * conditional restockedQuantity update, under the order row lock): a second press, or two admins at once, puts nothing more
 * back (NOTHING_TO_RECEIVE). The timeline records who received it. Per line, `damaged` of the units that came back and
 * `lost` units that never will are closed too, then written off (writeOffParcelUnits) — so only the good ones become
 * sellable stock. */
export async function receiveReturnedParcel(
  orderId: string,
  adminId: string,
  input: ReceiveReturnedParcelInput,
) {
  const timeZone = await getTimezone();
  const { order, replenished, moved, adjusted } = await prisma.$transaction(async (tx) => {
    // The lock comes first: a count or a second receipt can't slip in between the question and the answer.
    const [before] = await tx.$queryRaw<Array<{ orderNumber: string; receivedBackAt: Date | null }>>`SELECT "orderNumber", "receivedBackAt" FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
    const counted = await countedSince(tx, orderId, before?.receivedBackAt ?? null);
    const inspected = await inspectReturnedParcelInTx(tx, orderId, adminId, input);
    const goodOf = (r: { orderItemId: string; quantity: number }) => {
      const line = input.lines?.find((l) => l.orderItemId === r.orderItemId);
      return r.quantity - (line?.damaged ?? 0) - (line?.lost ?? 0);
    };
    const inCount = inspected.released.filter((r) => counted?.orderItemIds.includes(r.orderItemId) && goodOf(r) > 0);
    if (!counted || !inCount.length) return { ...inspected, adjusted: [] };
    const on = formatDateTime(counted.at, timeZone);
    if (input.alreadyCounted === undefined) {
      throw new AppError(409, `Stock was counted on ${on}, after this parcel was scanned back — say whether that count included it`, { code: "COUNTED_SINCE", countedAt: counted.at });
    }
    if (!input.alreadyCounted) return { ...inspected, adjusted: [] };
    const adjusted = [];
    for (const r of inCount) {
      const off = await offsetCountedInTx(tx, { variantId: r.variantId, units: goodOf(r), adminId, sourceId: randomUUID(), note: `${before!.orderNumber}: already in the stock count of ${on}` });
      adjusted.push(off.result);
    }
    const variants = new Set(inCount.map((r) => r.variantId));
    return { ...inspected, replenished: inspected.replenished.filter((v) => !variants.has(v)), adjusted };
  });
  for (const a of adjusted) afterAdjustment(a);
  notifyReplenished(replenished);
  notifyStockMoved(moved);
  return order;
}

type ReceiveReturnedParcelInput = { lines?: Array<{ orderItemId: string; quantity: number; damaged?: number; lost?: number }>; note?: string | null; damageNote?: string | null; alreadyCounted?: boolean };

/** The body of receiveReturnedParcel, in the caller's transaction (the scanner's receipt runs it after deciding the
 * outcome, scan-receive.service). `allowNothing`: a parcel in hand whose every unit is missing still records the receipt
 * instead of refusing (NOTHING_TO_RECEIVE) — the scanner checks itself that it isn't a repeat. The caller notifies
 * `replenished` / `moved` after commit. */
export async function inspectReturnedParcelInTx(tx: Prisma.TransactionClient, orderId: string, adminId: string, input: ReceiveReturnedParcelInput, opts: { allowNothing?: boolean } = {}) {
  const [locked] = await tx.$queryRaw<Array<{ status: OrderStatus; deletedAt: Date | null; orderNumber: string; receivedBackAt: Date | null }>>`
    SELECT status, "deletedAt", "orderNumber", "receivedBackAt" FROM "Order" WHERE id = ${orderId} FOR UPDATE
  `;
  if (!locked) throw AppError.notFound("Order not found");
  if (locked.deletedAt) throw AppError.badRequest("Restore this order before making changes");
  const isCustomerReturn = RETURN_RECEIPT_STATUSES.includes(locked.status);
  if (locked.status !== "CANCELLED" && !isCustomerReturn) {
    throw new AppError(409, "Only a cancelled parcel or a recorded customer return can be received back", { code: "NOT_AWAITING_RETURN" });
  }
  const items = await tx.orderItem.findMany({ where: { orderId }, select: { id: true, quantity: true, restockedQuantity: true, returnedQuantity: true, unitCostSnapshot: true } });
  const outstandingOf = (i: (typeof items)[number]) => (isCustomerReturn ? i.returnedQuantity : i.quantity) - i.restockedQuantity;
  const byId = new Map(items.map((i) => [i.id, i]));
  if (input.lines && new Set(input.lines.map((l) => l.orderItemId)).size !== input.lines.length) throw AppError.badRequest("Each item can be listed once");
  for (const l of input.lines ?? []) {
    const item = byId.get(l.orderItemId);
    if (!item) throw AppError.badRequest("That item isn't on this order");
    if ((l.damaged ?? 0) > l.quantity) throw AppError.badRequest("Damaged can't be more than what came back");
    const outstanding = Math.max(0, outstandingOf(item));
    if (l.quantity + (l.lost ?? 0) > outstanding) {
      throw new AppError(400, `Only ${outstanding} unit(s) of this item are still waiting to come back`, { code: "MORE_THAN_OUTSTANDING" });
    }
  }
  const requested = input.lines ? new Map(input.lines.map((l) => [l.orderItemId, l])) : null;
  const result = await releaseOrderLines(tx, orderId, isCustomerReturn ? "receive" : "release", {
    adminId,
    note: input.note?.trim() || "Parcel received back",
    lines: input.lines?.map((l) => ({ orderItemId: l.orderItemId, quantity: l.quantity + (l.lost ?? 0) })),
  });
  if (!result.released.length && !opts.allowNothing) throw new AppError(409, "Nothing is waiting to come back on this order — its stock was already restored", { code: "NOTHING_TO_RECEIVE" });

  const writeOffs: Array<{ variantId: string; quantity: number; unitCostMinor: number | null; reason: "DAMAGED" | "LOST"; ref: string }> = [];
  const goodVariants = new Set<string>();
  let good = 0;
  let damaged = 0;
  let lost = 0;
  for (const r of result.released) {
    const line = requested?.get(r.orderItemId);
    const unitCostMinor = byId.get(r.orderItemId)!.unitCostSnapshot;
    const d = line?.damaged ?? 0;
    const l = line?.lost ?? 0;
    if (d) writeOffs.push({ variantId: r.variantId, quantity: d, unitCostMinor, reason: "DAMAGED", ref: r.orderItemId });
    if (l) writeOffs.push({ variantId: r.variantId, quantity: l, unitCostMinor, reason: "LOST", ref: r.orderItemId });
    if (r.quantity - d - l > 0) goodVariants.add(r.variantId);
    good += r.quantity - d - l;
    damaged += d;
    lost += l;
  }
  const writeOffMovements = await writeOffParcelUnits(tx, { id: orderId, orderNumber: locked.orderNumber }, writeOffs, { adminId, note: input.damageNote?.trim() || null });

  const stillOut = items.reduce((s, i) => s + Math.max(0, outstandingOf(i)), 0) - result.released.reduce((s, r) => s + r.quantity, 0);
  const parts = [`${good} good`, damaged ? `${damaged} damaged${input.damageNote?.trim() ? ` (${input.damageNote.trim()})` : ""}` : "", lost ? `${lost} lost by the courier` : "", stillOut ? `${stillOut} still out` : ""];
  const updated = await tx.order.update({
    where: { id: orderId },
    data: {
      // Inspection implies the parcel is in hand: a receipt not scanned in (Order Operations phase 4) is recorded now.
      ...(locked.receivedBackAt ? {} : { receivedBackAt: new Date(), receivedBackByAdminId: adminId }),
      // Nothing left waiting: the parcel leaves the "To inspect" queue.
      ...(stillOut <= 0 ? { returnInspectedAt: new Date() } : {}),
      statusHistory: { create: { status: locked.status, note: `Parcel received back — ${parts.filter(Boolean).join(", ")}${input.note?.trim() ? ` (${input.note.trim()})` : ""}`, changedByAdminId: adminId } },
    },
    include,
  });
  return {
    order: updated,
    replenished: result.replenished.filter((v) => goodVariants.has(v)),
    moved: result.released.map((r) => r.variantId),
    released: result.released,
    writeOffMovements,
    stillOut,
  };
}

const PARTIAL_DELIVERY_RETURN_REASON = "Courier partial delivery — rejected by customer";

/** PAYMENT_LEDGER §5c backfill: partial deliveries reconciled before their return record carried values (`lines` null),
 * so the ledger still charged the whole order. Each gets the lines reconciliation writes today — the units that came
 * back are OrderItem.returnedQuantity minus what later item-level returns on the order recorded — valued with the
 * order's own pricing, and its payment projection refreshed. Dry run unless `apply`. Orders whose customer kept nothing
 * but are still Partly delivered are listed for staff to mark Returned (never moved automatically here). */
export async function backfillPartialDeliveryReturns(opts: { apply?: boolean } = {}) {
  const currency = await getCurrency();
  const pending = await prisma.returnRequest.findMany({
    where: { type: "RETURN", status: "APPROVED", reason: PARTIAL_DELIVERY_RETURN_REASON, lines: { equals: Prisma.DbNull } },
    select: { id: true, orderId: true },
  });
  const rows: Array<{ orderNumber: string; returnRequestId: string; value: number; keptNothing: boolean; status: string }> = [];
  for (const rr of pending) {
    const order = await prisma.order.findUniqueOrThrow({ where: { id: rr.orderId }, include: { items: true } });
    const later = await prisma.returnRequest.findMany({ where: { orderId: rr.orderId, type: "RETURN", status: "APPROVED", NOT: { id: rr.id } }, select: { lines: true } });
    const laterUnits = new Map<string, number>();
    for (const r of later) {
      for (const l of Array.isArray(r.lines) ? (r.lines as Array<{ orderItemId?: string; quantity?: number }>) : []) {
        if (l.orderItemId) laterUnits.set(l.orderItemId, (laterUnits.get(l.orderItemId) ?? 0) + (l.quantity ?? 0));
      }
    }
    const back = order.items
      .map((i) => ({ orderItemId: i.id, quantity: Math.max(0, i.returnedQuantity - (laterUnits.get(i.id) ?? 0)), restock: true }))
      .filter((e) => e.quantity > 0);
    if (!back.length) continue;
    // Valued as if not yet restocked: these are the units that already came back.
    const lines = valueItemReturn({ ...order, items: order.items.map((i) => ({ ...i, restockedQuantity: 0, returnedQuantity: 0 })) }, { items: back }, currency);
    const keptNothing = order.items.every((i) => (back.find((b) => b.orderItemId === i.id)?.quantity ?? 0) >= i.quantity);
    rows.push({ orderNumber: order.orderNumber, returnRequestId: rr.id, value: lines.reduce((n, l) => n + l.value, 0), keptNothing, status: order.status });
    if (opts.apply) {
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${order.id} FOR UPDATE`;
        await tx.returnRequest.update({ where: { id: rr.id }, data: { lines: lines as unknown as Prisma.InputJsonValue } });
        await refreshPaymentStatus(tx, order.id, currency);
      });
    }
  }
  return { checked: pending.length, rows };
}

/** Un-hides a soft-deleted order. A pre-shipment order had its reservation released when it was trashed, so
 * restoring takes those units back (all-or-nothing — 409 if they have been sold since, so the order can never
 * come back active without the stock it needs). Closed or shipped orders changed no stock when trashed, so
 * restoring them is purely a record correction. */
export async function restoreOrder(orderId: string, adminId?: string) {
  let moved: string[] = [];
  const order = await prisma.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<Array<{ status: OrderStatus; deletedAt: Date | null }>>`
      SELECT status, "deletedAt" FROM "Order" WHERE id = ${orderId} FOR UPDATE
    `;
    if (!locked) throw AppError.notFound("Order not found");
    if (!locked.deletedAt) return tx.order.findUniqueOrThrow({ where: { id: orderId }, include });

    if (PRE_SHIPMENT_STATUSES.includes(locked.status)) {
      moved = await reReserveOrderLines(tx, orderId, { adminId, note: "Stock re-reserved — order restored from Trash" });
    }
    return tx.order.update({ where: { id: orderId }, data: { deletedAt: null, deletedByAdminId: null }, include });
  });
  notifyStockMoved(moved);
  return order;
}

/** Irreversible — only meaningful for an order already in Trash (mirrors permanentlyDeleteCategory).
 * OrderItem/OrderStatusHistory/ReturnRequest all cascade-delete with the order. StockMovement.orderId
 * is a plain historical column with no FK relation to Order (it's an append-only ledger), so it's
 * untouched and simply keeps a now-orphaned reference — by design, an audit ledger is meant to
 * outlive the order it references. */
export async function permanentlyDeleteOrder(orderId: string) {
  const order = await getOrderById(orderId);
  if (!order.deletedAt) throw AppError.badRequest("Move the order to Trash before deleting it permanently");

  await prisma.order.delete({ where: { id: orderId } });
}

/** Bulk status change: every order goes through the same state machine as a single change (its own transaction,
 * validation and side effects), one at a time so a batch touching the same variants doesn't contend. An order the
 * matrix refuses is reported, not fatal to the rest of the batch. */
export async function bulkUpdateOrderStatus(ids: string[], status: OrderStatus, adminId: string, note?: string | null): Promise<BulkOrderStatusResult> {
  const result: BulkOrderStatusResult = { updated: [], unchanged: [], failed: [] };
  for (const id of ids) {
    try {
      const outcome = await prisma.$transaction((tx) => applyOrderTransition(tx, id, { status, note: note ?? undefined }, { adminId }));
      await runTransitionSideEffects(outcome);
      (outcome.changed ? result.updated : result.unchanged).push(id);
    } catch (err) {
      const orderNumber = (await prisma.order.findUnique({ where: { id }, select: { orderNumber: true } }))?.orderNumber ?? null;
      result.failed.push({ id, orderNumber, reason: err instanceof AppError ? err.message : "Unexpected error" });
      if (!(err instanceof AppError)) captureError(err, { msg: `[orders] bulk status ${id} failed:` });
    }
  }
  return result;
}

export interface BulkOrderOutcome {
  succeeded: string[];
  failed: Array<{ id: string; orderNumber: string | null; reason: string }>;
}

/** Runs one order command per id, one at a time (each is its own transaction), and reports each outcome — a refused
 * order (e.g. restore → 409 stock gone) never hides which others went through. */
async function forEachOrder(ids: string[], label: string, run: (id: string) => Promise<unknown>): Promise<BulkOrderOutcome> {
  const result: BulkOrderOutcome = { succeeded: [], failed: [] };
  for (const id of ids) {
    try {
      await run(id);
      result.succeeded.push(id);
    } catch (err) {
      const orderNumber = (await prisma.order.findUnique({ where: { id }, select: { orderNumber: true } }))?.orderNumber ?? null;
      result.failed.push({ id, orderNumber, reason: err instanceof AppError ? err.message : "Unexpected error" });
      if (!(err instanceof AppError)) captureError(err, { msg: `[orders] bulk ${label} ${id} failed:` });
    }
  }
  return result;
}

export function bulkDeleteOrders(ids: string[], adminId: string) {
  return forEachOrder(ids, "trash", (id) => deleteOrder(id, adminId));
}

export function bulkRestoreOrders(ids: string[], adminId: string) {
  return forEachOrder(ids, "restore", (id) => restoreOrder(id, adminId));
}

export function bulkPermanentlyDeleteOrders(ids: string[]) {
  return forEachOrder(ids, "permanent delete", (id) => permanentlyDeleteOrder(id));
}
