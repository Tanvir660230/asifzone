import { z } from "zod";
import { ORDER_HEARD_FROM } from "../order-heard-from";
import { bdPhoneSchema, nullableBdPhone, nullableEmail, nullableString, paginationQuerySchema } from "./common";
import { couponCartItemSchema } from "./coupon";
import { BD_DIVISIONS, moveSecondPhoneToAlt } from "../country/bd";
import { ORDER_EXCEPTION_IDS } from "../order-exceptions";
import { newOrderFieldsSchema, ownFieldFilterSchema } from "../own-fields";

export const orderStatusEnum = z.enum([
  "PENDING",
  "CONFIRMED",
  "PROCESSING",
  "PACKED",
  "SHIPPED",
  "DELIVERED",
  "PARTIALLY_DELIVERED",
  "CANCELLED",
  "RETURNED",
  "REFUNDED",
]);

export const paymentMethodEnum = z.enum(["COD", "SSLCOMMERZ", "EPS_PG"], { errorMap: () => ({ message: "Choose how you'd like to pay" }) });
// A projection of the payment ledger (docs/PAYMENT_LEDGER.md §4); PARTIALLY_REFUNDED since Phase 4; PARTIALLY_PAID and
// CREDITED since the order-adjustments phase (docs/ORDER_ADJUSTMENTS.md §5).
export const paymentStatusEnum = z.enum(["UNPAID", "PARTIALLY_PAID", "PAID", "FAILED", "REFUNDED", "PARTIALLY_REFUNDED", "CREDITED"]);

/** Every raw `delivery_status` value Steadfast's API can return (courier.service.ts's
 * mapSteadfastStatusToOrderStatus only understands a subset of these) — shared so the admin
 * courier-status filter offers exactly the values Order.courierStatus can actually hold. */
export const COURIER_DELIVERY_STATUSES = [
  "in_review",
  "pending",
  "hold",
  "delivered_approval_pending",
  "partial_delivered_approval_pending",
  "cancelled_approval_pending",
  "unknown_approval_pending",
  "delivered",
  "partial_delivered",
  "cancelled",
  "unknown",
] as const;

/** Client-side fallback shown only before real settings have loaded — the authoritative fee is
 * always looked up from StoreSetting (Dhaka vs. outside-Dhaka) at order-creation time. */
export const SHIPPING_FEE_DHAKA_FALLBACK = 60;
export const SHIPPING_FEE_OUTSIDE_DHAKA_FALLBACK = 120;

export const checkoutItemSchema = z.object({
  variantId: z.string().cuid(),
  quantity: z.number().int().min(1).max(20),
});

/** The size finder as the shopper used it (landing page, 2026-11-24): their answers, what it recommended and the size
 * they ordered. Saved on the order as a snapshot, so a later order never overwrites earlier measurements. */
export const sizeAssistSchema = z.object({
  heightIn: z.number().int().min(48).max(96),
  weightKg: z.number().min(20).max(250),
  chestIn: z.number().min(20).max(70).nullable().optional(),
  usualSize: z.string().trim().max(12).nullable().optional(),
  overLayer: z.boolean().optional(),
  fullerBelly: z.boolean().optional(),
  /** Who used the finder: the shopper (product / landing page) or staff on the call (Orders › New order). */
  by: z.enum(["shopper", "staff"]).optional(),
  heightUnit: z.literal("ft-in").default("ft-in"),
  weightUnit: z.literal("kg").default("kg"),
  /** What the finder recommended. */
  recommended: z.string().trim().min(1).max(12),
  /** The size on the order; differs from recommended when the shopper picked another one after using the finder. */
  chosen: z.string().trim().min(1).max(12),
  accepted: z.boolean(),
});
export type SizeAssist = z.infer<typeof sizeAssistSchema>;

// The checkout form shows these messages to shoppers as they are, so each one says what to do. Name and address are
// trimmed first, so a field of only spaces counts as empty.
export const checkoutSchema = z.object({
  items: z.array(checkoutItemSchema).min(1, "Cart is empty"),
  customerName: z.string().trim().min(1, "Enter your full name").max(200, "Keep your name under 200 characters"),
  customerEmail: nullableEmail("Enter a valid email address, or leave it empty"),
  customerPhone: bdPhoneSchema(),
  /** A second number the courier can call — optional; blank means none. */
  altPhone: nullableBdPhone(),
  // District and thana are optional (owner 2026-11-24: shoppers who skipped them could not order). Without them the
  // server reads the district from the address (checkoutDistrict) or charges the default zone.
  shippingDivision: z.union([z.enum(BD_DIVISIONS), z.literal("")]).optional().default(""),
  shippingDistrict: z.string().trim().max(120).optional().default(""),
  shippingArea: z.string().trim().max(120).optional().default(""),
  shippingAddressLine: z.string().trim().min(1, "Enter your house, road and area").max(500, "Keep the address under 500 characters"),
  /** No district picked or read from the address: the delivery zone the shopper chose ("Inside Dhaka" / "Outside Dhaka"). */
  shippingZoneKey: z.string().trim().max(60).optional(),
  paymentMethod: paymentMethodEnum,
  couponCode: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(1).max(64).optional()),
  notes: nullableString(500),
  /// The storefront analytics session id (see PageView) — lets revenue be attributed back to a
  /// traffic source/campaign. Optional: omitted for old clients or if tracking failed to init.
  sessionId: z.string().max(64).optional(),
  /** The token of the quote the customer was shown (POST /api/v1/checkout/quote). When present, the order is refused
   * with 409 QUOTE_CHANGED if the server's price no longer matches it — a stale price is never charged. Never a price. */
  quoteToken: z.string().max(128).optional(),
  /** Pay as much as possible from the signed-in customer's store balance. A choice, never an amount: the server
   * applies min(balance, total) under a lock. Ignored for guests (docs/ORDER_ADJUSTMENTS.md §6). */
  useStoreCredit: z.boolean().optional(),
  /** The size finder's answers and result, when the shopper used it (landing pages). */
  sizeAssist: sizeAssistSchema.optional(),
});

/** The checkout as the API receives it: a second number typed into the phone field ("017…, 018…", "০১৭… অথবা ০১৮…")
 * moves to the blank alt number before validation, so the shopper keeps both instead of being refused. The form
 * itself uses checkoutSchema (its fields are picked and omitted there). */
export const checkoutRequestSchema = z.preprocess((body) => moveSecondPhoneToAlt(body), checkoutSchema);

/** The canonical quote request (POST /api/v1/checkout/quote): what to price, never a price. Address fields are
 * optional — without them the quote says shipping is calculated once an address is chosen. */
export const quoteRequestSchema = z.object({
  items: z.array(checkoutItemSchema).min(1, "Cart is empty").max(100),
  couponCode: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.string().min(1).max(64).optional()),
  shippingDivision: z.string().max(120).optional(),
  shippingDistrict: z.string().max(120).optional(),
  shippingPostcode: z.string().max(20).optional(),
  /** The address text, to read the district from when none is picked (storefront, where district is optional). */
  shippingAddressLine: z.string().max(500).optional(),
  /** No district picked or found: price with the default zone instead of leaving shipping open (storefront only). */
  unknownUsesDefault: z.boolean().optional(),
  /** With unknownUsesDefault and no place in the address: the zone the shopper chose. */
  shippingZoneKey: z.string().max(60).optional(),
  /** Lets the admin "Create order" page quote for a specific customer (per-customer coupon limits). Admin only. */
  customerId: z.string().cuid().optional(),
});

/** Powers the admin "Create order" page (phone/Facebook orders entered by staff) — reuses the same
 * item/customer/shipping shape as checkoutSchema (so it goes through the exact same createOrder
 * pipeline: atomic stock decrement, flash-sale/coupon pricing, product/price snapshotting) but
 * swaps the online-gateway payment path for one that doesn't make sense with no admin at a
 * keyboard on the other end: paymentMethod is COD-only, and `markPaid` lets staff record a sale
 * already settled outside the system (cash in hand, bKash/Nagad) without faking a gateway
 * transaction. `customerId` lets staff attach the order to an existing customer they looked up
 * instead of falling back to checkoutSchema's guest phone/email matching. */
export const adminCreateOrderSchema = z.object({
  items: z.array(checkoutItemSchema).min(1, "Add at least one item"),
  customerId: z.string().cuid().optional(),
  customerName: z.string().min(1, "Write the name").max(200),
  customerEmail: nullableEmail(),
  customerPhone: bdPhoneSchema(),
  shippingDivision: z.enum(BD_DIVISIONS),
  shippingDistrict: z.string().min(1, "Pick the district").max(120),
  // Thana is optional (2026-11-28, as on checkout since 2026-11-24): a phone order, or an incomplete order turned into
  // one on the confirmation call, must not be blocked when the customer doesn't know it. The attention list asks for it.
  shippingArea: z.string().trim().max(120),
  shippingAddressLine: z.string().min(1, "Write the delivery address").max(500),
  paymentMethod: z.literal("COD"),
  markPaid: z.boolean().optional(),
  /** Owner decision D24: a phone order is confirmed on the call that placed it — create it CONFIRMED (same transaction).
   * Omitted / false keeps the old behaviour (PENDING). The admin form sends true by default. */
  confirmNow: z.boolean().optional(),
  /** Pay from the selected customer's store balance first (requires `customerId`); the rest stays due. */
  useStoreCredit: z.boolean().optional(),
  couponCode: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(1).max(64).optional()),
  notes: nullableString(500),
  /** Same stale-quote guard as checkout (see checkoutSchema.quoteToken). */
  quoteToken: z.string().max(128).optional(),
  /** Staff pricing on a phone order (orders.adjust_price): deliver free, and/or the amount the customer agreed to pay —
   * the order total is set to exactly this; the difference is the order's price adjustment (a discount when lower). */
  freeDelivery: z.boolean().optional(),
  finalTotal: z.coerce.number().min(0).max(10_000_000).optional(),
  /** Why (shown on the order timeline), e.g. "regular customer". */
  pricingNote: nullableString(300),
  /** Made from this Inbox conversation (chat to order): the order and the chat are linked. */
  conversationId: z.string().cuid().optional(),
  /** Made from an incomplete order (docs/INCOMPLETE_ORDERS.md): that lead is closed as ordered. */
  checkoutLeadId: z.string().cuid().optional(),
  /** Where the customer says they saw the shop ("কোথায় দেখেছেন?") — attributes a phone/chat order to a channel. */
  heardFrom: z.enum(ORDER_HEARD_FROM).optional(),
  /** Staff's size check on the call (height/weight → the size the table gives), kept like the shopper's finder. */
  /** Staff's size check on the call (height/weight → the size the table gives), kept like the shopper's finder. */
  sizeAssist: sizeAssistSchema.optional(),
  /** The store's own fields (docs/OWN_FIELDS.md): field id → what was typed. */
  ownFields: newOrderFieldsSchema.optional(),
  /** Sold and handed over in the shop, paid in cash now: the order is created paid, with no delivery charge, and
   * delivered at once — no courier. */
  soldInShop: z.boolean().optional(),
  /** Where the shop sale's cash went: the shop's cash account (default), or the owner kept it (an owner drawing). */
  shopCashTo: z.enum(["CASH", "OWNER"]).optional(),
  /** The cash account it went into; omitted = the shop's main cash account. */
  shopCashAccountId: z.string().cuid().optional(),
});

function csvToStatusArray(value: unknown) {
  if (typeof value === "string" && value.length > 0) return value.split(",");
  return undefined;
}

export const orderListQuerySchema = paginationQuerySchema.extend({
  // The Orders list offers 25/50/100/200 rows a page (Order Operations plan M10); other lists keep the common cap of 100.
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  status: orderStatusEnum.optional(),
  // Comma-separated alternative to `status` for quick filters that mean "one of several statuses"
  // (e.g. Cancelled/Returned) — kept as a separate param so every existing single-status caller is unaffected.
  statusIn: z.preprocess(csvToStatusArray, z.array(orderStatusEnum).optional()),
  paymentStatus: paymentStatusEnum.optional(),
  paymentMethod: paymentMethodEnum.optional(),
  search: z.string().trim().min(1).max(200).optional(),
  // "true" = only soft-deleted orders (the admin restore view); omitted/"false" = normal listing.
  deleted: z.enum(["true", "false"]).optional(),
  // "true"/"false" filters on whether courierConsignmentId is set — lets an admin isolate orders
  // that still need to be handed to a courier (the bulk-booking workflow's main use case).
  courierBooked: z.enum(["true", "false"]).optional(),
  // Raw Steadfast delivery_status string (e.g. "in_review", "delivered", "cancelled") — stored as-is
  // on Order.courierStatus, so filtered as-is rather than through our own OrderStatus enum.
  courierStatus: z.string().min(1).max(50).optional(),
  shippingDivision: z.enum(BD_DIVISIONS).optional(),
  shippingDistrict: z.string().min(1).max(120).optional(),
  // "true" = only PENDING orders whose confirmation-call follow-up is due now or overdue
  // (followUpAt <= now) — the callback queue. No "false" variant; omit the param for the normal listing.
  followUpDue: z.enum(["true"]).optional(),
  // Order hold (docs/ORDER_HOLD.md): "on" = only held orders, "off" = only orders not on hold.
  hold: z.enum(["on", "off"]).optional(),
  // One of the store's own tags (docs/OWN_TAGS.md), by id.
  ownTag: z.string().min(1).max(40).optional(),
  ownField: ownFieldFilterSchema.optional(),
  /** Owner decision Q6: Cash-on-delivery orders still PENDING after the store's codPendingHours — an operator decides each one. */
  codPendingStale: z.enum(["true"]).optional(),
  // "true" = every order a person has to act on (the "Needs action" queue) — one predicate shared with the stats count.
  needsAction: z.enum(["true"]).optional(),
  // "true" = only CANCELLED orders still holding money (paymentStatus PAID or PARTIALLY_REFUNDED) — the refund-risk
  // queue behind getOrderStats().cancelledButPaidCount. No "false" variant; omit for the normal listing.
  cancelledButPaid: z.enum(["true"]).optional(),
  // "true" = only RETURNED orders still holding money — the "returned, refund may be owed" alert's queue.
  refundDue: z.enum(["true"]).optional(),
  // "true" = only booked orders the courier has put on hold or whose last status sync failed.
  courierIssue: z.enum(["true"]).optional(),
  // Customer confirmation queues (Order Operations phase 3): Call now / Call later / Escalated.
  confirmQueue: z.enum(["callNow", "callLater", "escalated"]).optional(),
  // Parcel-operations queues (Order Operations phase 4): Handover pending / Coming back / Inspection / Discrepancy.
  parcelQueue: z.enum(["handoverPending", "comingBack", "inspectionPending", "scanDiscrepancy", "stuckInTransit", "returnOverdue", "deliveredUnpaid"]).optional(),
  // "active" = the daily work list (finished orders left out); "history" = only finished orders — Order history. A
  // finished order is closed for good with nothing left to settle, reconcile, receive, inspect or refund (order-history.ts).
  scope: z.enum(["active", "history"]).optional(),
  // Exception Center (docs/WAREHOUSE_OPERATIONS.md §5): parcels whose facts disagree or waited too long (order-exceptions.ts).
  exception: z.enum(ORDER_EXCEPTION_IDS).optional(),
  // A day (YYYY-MM-DD) means that whole day in the store's calendar — the server turns it into its start / the next
  // day's start (order.service); a full timestamp is taken as given.
  dateFrom: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.coerce.date()]).optional(),
  dateTo: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.coerce.date()]).optional(),
  // Daily-pulse drill-down (docs/METRICS_REGISTRY.md §4.5): the orders that reached a step on a business date — e.g. every
  // parcel sent to the courier on 2026-10-04. Both are needed; the list is exactly the set the pulse counted.
  opsEvent: z.enum(["confirmed", "booked", "delivered", "partially_delivered", "returned", "cancelled"]).optional(),
  opsDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").optional(),
  // Powers the sortable column headers on the admin orders table — restricted to plain scalar
  // columns Prisma can order by directly (no relations/joins).
  // statusChangedAt = "latest activity": the list's default order (Order Operations phase 2).
  sortBy: z.enum(["orderNumber", "customerName", "paymentStatus", "total", "status", "createdAt", "statusChangedAt"]).optional(),
  sortDir: z.enum(["asc", "desc"]).optional(),
});

export const bulkOrderIdsSchema = z.object({ ids: z.array(z.string().cuid()).min(1).max(500) });

/** The Tahafi chat app (2026-12-04): "has this phone ordered on the website, and how did it go?" before a chat
 * order is taken again. Phones in the body, not the URL, so they stay out of access logs. */
export const ordersByPhoneSchema = z.object({
  phones: z.array(bdPhoneSchema()).min(1).max(50),
  sinceDays: z.coerce.number().int().min(1).max(730).default(365),
});

/** The Tahafi chat app's courier check (service key, 2026-12-08): a phone's Steadfast delivery score. Few phones per call:
 * a fresh check is one Steadfast call each, and Steadfast answers a burst with HTTP 429. */
export const courierScoreByPhoneSchema = z.object({
  phones: z.array(bdPhoneSchema()).min(1).max(5),
  /** A score checked this many days ago or less is returned as it is; older (or none) is asked again. */
  maxAgeDays: z.coerce.number().int().min(0).max(90).default(7),
});

/** Owner decision D22 (docs/BUSINESS_DECISIONS.md, 2026-10-08): an admin cancelling an order says why. The reason is the status
 * note, so it lands on the order timeline and in the audit trail. Courier reports and customer self-cancel write their
 * own note and don't come through these schemas. */
export const CANCELLATION_REASON_MIN_LENGTH = 3;
export function cancellationReasonMissing(status: string, note: string | null | undefined): boolean {
  return status === "CANCELLED" && (note ?? "").trim().length < CANCELLATION_REASON_MIN_LENGTH;
}

/**
 * DR-8: the moves that need a written reason — cancelling (D22) and the T3 correction SHIPPED → PACKED ("marked shipped
 * too early"). Money and stock effects, or undoing a fact, deserve a why; routine forward moves don't. The schema can only
 * check cancel (it doesn't know the current status); the transition command checks T3 against the locked status.
 */
export function transitionNeedsReason(from: string | null | undefined, to: string): "cancel" | "correction" | null {
  if (to === "CANCELLED") return "cancel";
  if (from === "SHIPPED" && to === "PACKED") return "correction";
  return null;
}

export function transitionReasonMissing(from: string | null | undefined, to: string, note: string | null | undefined): boolean {
  return transitionNeedsReason(from, to) !== null && (note ?? "").trim().length < CANCELLATION_REASON_MIN_LENGTH;
}
const requireCancellationReason = <T extends { status: string; note?: string | null }>(value: T, ctx: z.RefinementCtx) => {
  if (cancellationReasonMissing(value.status, value.note)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["note"], message: "Give a reason for cancelling this order" });
  }
};

export const bulkOrderStatusSchema = bulkOrderIdsSchema
  .extend({ status: orderStatusEnum, note: nullableString(500) })
  .superRefine(requireCancellationReason);
export const bulkCourierBookSchema = bulkOrderIdsSchema;
/** Book one order with Pathao or RedX: the place staff picked from that courier's own lists. */
export const bookAlternateCourierSchema = z.object({
  cityId: z.number().int().positive().optional(),
  zoneId: z.number().int().positive().optional(),
  areaId: z.number().int().positive().optional(),
  areaName: z.string().trim().max(120).optional(),
});
/** Link a parcel that already exists on Steadfast (its answer to our booking was lost, or it was made in the panel). */
export const linkCourierConsignmentSchema = z.object({
  consignmentId: z.string().trim().regex(/^\d{4,20}$/, "Consignment ID is the number Steadfast shows, digits only"),
  trackingCode: z.string().trim().regex(/^[A-Za-z0-9]{6,40}$/, "Tracking code is letters and digits, e.g. SFR261111ST…BD"),
  /** The public link the Steadfast panel's "Copy tracking link" gives (steadfast.com.bd/tl/…). It can't be built from the
   * tracking code, so it is copied; it also vouches for a panel-made parcel when the store's API key can't confirm it. */
  trackingLink: z
    .string()
    .trim()
    .regex(/^https:\/\/steadfast\.com\.bd\/tl\/[A-Za-z0-9_-]{8,80}$/, "Paste the link from Steadfast's “Copy tracking link” (https://steadfast.com.bd/tl/…)")
    .optional(),
});
export type LinkCourierConsignmentInput = z.infer<typeof linkCourierConsignmentSchema>;
export const bulkDeliveryScoreCheckSchema = bulkOrderIdsSchema;

/** Mark booked parcels as on another courier account (Order.courierExternal), or back on ours. */
export const bulkCourierExternalSchema = bulkOrderIdsSchema.extend({ external: z.boolean() });

export const updateOrderStatusSchema = z
  .object({
    status: orderStatusEnum,
    note: nullableString(500),
  })
  .superRefine(requireCancellationReason);

export const updateOrderDetailsSchema = z.object({
  trackingNumber: nullableString(120),
  carrier: nullableString(80),
  adminNotes: nullableString(2000),
  /** Staff's own wording of the note the courier sees; blank/null goes back to the one built from the courier-note rules.
   * Refused once a courier is booked (the parcel already carries its note). */
  courierNote: nullableString(500),
  // Lets an admin correct a customer/shipping mistake caught during the pre-shipping confirmation
  // call — optional (not nullable) because these columns are required strings on Order; there's no
  // valid "clear it" operation, only "replace it". Same validators as adminCreateOrderSchema so a
  // corrected value has to meet the same bar a fresh order would.
  customerName: z.string().min(1).max(200).optional(),
  customerPhone: bdPhoneSchema().optional(),
  altPhone: nullableBdPhone(),
  shippingDivision: z.enum(BD_DIVISIONS).optional(),
  shippingDistrict: z.string().min(1).max(120).optional(),
  shippingArea: z.string().trim().max(120).optional(), // thana is optional (2026-11-24)
  shippingAddressLine: z.string().min(1).max(500).optional(),
});

/** Order details as the API receives them — the same second-number move as checkoutRequestSchema. */
export const updateOrderDetailsRequestSchema = z.preprocess((body) => moveSecondPhoneToAlt(body), updateOrderDetailsSchema);

/** "Hold — call back later": the outcome of a confirmation call that was neither a clear yes
 * (→ CONFIRMED) nor a clear no (→ CANCELLED) — order.status is deliberately left untouched. */
export const holdOrderSchema = z.object({
  followUpAt: z.coerce.date(),
  note: nullableString(500),
});

/** A manual nudge to the order total an admin applies during the confirmation call — negative for
 * a negotiated/goodwill discount, positive for a surcharge. Replaces whatever priceAdjustment was
 * already on the order (not additive), so the UI always sends the new total adjustment, not a delta. */
export const adjustOrderPriceSchema = z.object({
  priceAdjustment: z.coerce.number().min(-100000).max(100000),
  note: nullableString(500),
});

/** A delivered COD order whose courier collected less than the order says: what it was (docs/PAYMENT_LEDGER.md §5d).
 * `collected` is only used when Steadfast never said an amount. REFUSED: the customer did not take the goods (only the
 * delivery charge came in) — the order is returned and what was collected is the return charge (§5a). */
export const DOOR_DECISIONS = ["AGREED_PRICE", "STILL_OWED", "COLLECTED_IN_FULL", "REFUSED"] as const;
export const doorShortfallSchema = z.object({
  decision: z.enum(DOOR_DECISIONS),
  collected: z.coerce.number().min(0).max(1_000_000).optional().nullable(),
  note: z.string().trim().min(3, "Say why, in a few words").max(300),
});

/** Admin resolves a PARTIALLY_DELIVERED order (Steadfast "partial_delivered") by declaring how
 * many units of each line item actually came back — anything not listed (or listed as 0) is
 * assumed kept by the customer. `damaged`: how many of the returned units can't be sold again (written off).
 * See reconcilePartialDelivery in order.service.ts. */
export const reconcilePartialDeliverySchema = z.object({
  items: z
    .array(
      z
        .object({
          orderItemId: z.string().cuid(),
          returnedQuantity: z.number().int().min(0).max(10000),
          damaged: z.number().int().min(0).max(10000).optional(),
        })
        .refine((e) => (e.damaged ?? 0) <= e.returnedQuantity, { message: "Damaged can't be more than what came back", path: ["damaged"] }),
    )
    .min(1)
    .max(100)
    .refine((items) => new Set(items.map((e) => e.orderItemId)).size === items.length, { message: "Each item can be listed once" }),
});

/** A parcel cancelled after shipping, physically back at the shop (inventory recovery F-d). `lines`: what came back,
 * when not the whole parcel; omitted = every unit still outstanding, all sellable. Per line, `quantity` units came back,
 * `damaged` of them can't be sold again (written off), and `lost` more never came back (the courier lost them) — both
 * close the line without adding sellable stock. Lines left out stay outstanding. */
export const receiveReturnedParcelSchema = z.object({
  lines: z
    .array(
      z
        .object({
          orderItemId: z.string().cuid(),
          quantity: z.number().int().min(0).max(10000),
          damaged: z.number().int().min(0).max(10000).optional(),
          lost: z.number().int().min(0).max(10000).optional(),
        })
        .refine((l) => (l.damaged ?? 0) <= l.quantity, { message: "Damaged can't be more than what came back", path: ["damaged"] })
        .refine((l) => l.quantity + (l.lost ?? 0) > 0, { message: "Nothing to receive on this line", path: ["quantity"] }),
    )
    .min(1)
    .max(100)
    .refine((lines) => new Set(lines.map((l) => l.orderItemId)).size === lines.length, { message: "Each item can be listed once" })
    .optional(),
  note: z.string().trim().max(300).optional().nullable(),
  damageNote: z.string().trim().max(200).optional().nullable(),
  /** The stock was counted after the parcel was scanned back: true = that count included it (nothing is added to stock). */
  alreadyCounted: z.boolean().optional(),
});
export type ReceiveReturnedParcelInput = z.infer<typeof receiveReturnedParcelSchema>;

export const validateCouponSchema = z.object({
  code: z.string().min(1).max(64),
  subtotal: z.number().positive(),
  items: z.array(couponCartItemSchema).max(50).optional(),
});

/** An order number as a customer types or pastes it ("#ord-20261225-xxl9i5 ", spaces inside, a long dash) → the stored
 * form, which is always capitals (apps/api/src/lib/order-number.ts). */
export function tidyOrderNumber(raw: string): string {
  return raw.replace(/[\u2010-\u2015\u2212]/g, "-").replace(/[\s#]+/g, "").toUpperCase();
}

export const trackOrderSchema = z.object({
  orderNumber: z.string().max(64).transform(tidyOrderNumber).pipe(z.string().min(1)),
  phone: bdPhoneSchema(),
});

// orderNumber comes from the route param (/orders/:orderNumber/retry-payment), not the body — same
// ownership check as trackOrder (phone must match), so only the customer who placed the order can
// start a new payment attempt on it.
export const retryPaymentSchema = z.object({
  phone: bdPhoneSchema(),
});

export type CheckoutInput = z.infer<typeof checkoutSchema>;
export type AdminCreateOrderInput = z.infer<typeof adminCreateOrderSchema>;
export type OrderListQuery = z.infer<typeof orderListQuerySchema>;
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;
export type UpdateOrderDetailsInput = z.infer<typeof updateOrderDetailsSchema>;
export type HoldOrderInput = z.infer<typeof holdOrderSchema>;
export type AdjustOrderPriceInput = z.infer<typeof adjustOrderPriceSchema>;
export type DoorShortfallInput = z.infer<typeof doorShortfallSchema>;
export type DoorDecision = (typeof DOOR_DECISIONS)[number];
export type ReconcilePartialDeliveryInput = z.infer<typeof reconcilePartialDeliverySchema>;
export type BulkOrderIdsInput = z.infer<typeof bulkOrderIdsSchema>;
export type BulkOrderStatusInput = z.infer<typeof bulkOrderStatusSchema>;

/** Result of a bulk status change: each order goes through the state machine on its own, so some can be refused. */
export interface BulkOrderStatusResult {
  updated: string[];
  unchanged: string[];
  failed: Array<{ id: string; orderNumber: string | null; reason: string }>;
}
export type BulkCourierBookInput = z.infer<typeof bulkCourierBookSchema>;
export type BulkDeliveryScoreCheckInput = z.infer<typeof bulkDeliveryScoreCheckSchema>;
export type QuoteRequestInput = z.infer<typeof quoteRequestSchema>;
export type ValidateCouponInput = z.infer<typeof validateCouponSchema>;
export type TrackOrderInput = z.infer<typeof trackOrderSchema>;
export type RetryPaymentInput = z.infer<typeof retryPaymentSchema>;
export type OrderStatus = z.infer<typeof orderStatusEnum>;
export type PaymentMethod = z.infer<typeof paymentMethodEnum>;
export type PaymentStatus = z.infer<typeof paymentStatusEnum>;
export type BdDivision = (typeof BD_DIVISIONS)[number];
