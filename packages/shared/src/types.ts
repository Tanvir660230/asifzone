import type { FraudCategory, OtherCourierRecord } from "./courier-trust";
import type { ProductAvailability } from "./engines/availability";
import type { PublicIntegrationIds } from "./integrations";
// Shapes returned by the API (JSON-serialized: Decimal/Date become strings).

// CustomerTag is exported from schemas/customer.ts (derived from customerTagEnum) — imported here
// rather than redeclared, to avoid a duplicate-export collision via the package's barrel index.ts.
import type { CustomerTag } from "./schemas/customer";
import type { OwnTagChip } from "./own-tags";
import type { InvoiceField, OwnFieldShown } from "./own-fields";
import type { HomepageSectionType } from "./schemas/homepage-section";
import type { StorefrontDesign } from "./storefront-design";
import type { ProductType } from "./config/product-types";
import type { ProductResolvedView } from "./schemas/catalog";
import type { CompletenessResult } from "./completeness";
import type { ProductStatus } from "./schemas/product";
import type { ResolvedSection, SectionOverride } from "./sections";

export interface StockMovement {
  id: string;
  variantId: string;
  change: number;
  reason: "ORDER" | "RESTOCK" | "ADJUSTMENT" | "RETURN" | "CANCELLATION" | "IMPORT" | "DAMAGED" | "LOST" | "PURCHASE_RECEIPT" | "PURCHASE_RETURN" | "PRODUCTION_ISSUE" | "PRODUCTION_RETURN" | "PRODUCTION_RECEIPT" | "PACKAGING_USE";
  orderId: string | null;
  adminId: string | null;
  note: string | null;
  createdAt: string;
  /** Stock correction (docs/STOCK_HUB.md §10): this entry undoes that one / was undone by that one. */
  reversesMovementId?: string | null;
  reverses?: { id: string; createdAt: string; change: number } | null;
  reversedBy?: { id: string; createdAt: string } | null;
  variant?: {
    sku: string;
    size: string;
    color: string;
    product: { id: string; name: string; slug: string };
  };
  admin?: { name: string } | null;
}

export interface StockDiscrepancy {
  variantId: string;
  sku: string;
  productName: string;
  currentStock: number;
  ledgerSum: number;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  imageUrl: string | null;
  imageAltText: string | null;
  /** Wide (16:10) photo for wide category tiles; null = they use imageUrl. */
  wideImageUrl: string | null;
  bannerImageUrl: string | null;
  sortOrder: number;
  isActive: boolean;
  isFeatured: boolean;
  seoTitle: string | null;
  seoDescription: string | null;
  parentId: string | null;
  /** Admin reads only: courier-note rules every product in this category carries. */
  courierNoteRuleIds?: string[];
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  children?: Category[];
}

/** Public per-category availability: product counts only, never unit quantities (P0-04). */
export interface CategoryAvailabilityStat {
  totalProducts: number;
  inStockProducts: number;
}

/** Admin-only (`GET /api/categories/stock-map`, `inventory.read`): adds the unit total. */
export interface CategoryStockStat extends CategoryAvailabilityStat {
  totalStock: number;
}

/** The public category-page summary (`GET /api/categories/slug/:slug/stock`). */
export interface CategoryStockOverview {
  total: CategoryAvailabilityStat;
  subcategories: (CategoryAvailabilityStat & { id: string; name: string; slug: string })[];
}

export interface AttributeValue {
  id: string;
  attributeId: string;
  value: string;
  colorHex: string | null;
  sortOrder: number;
}

export interface Attribute {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
  values: AttributeValue[];
  createdAt: string;
  updatedAt: string;
}


export interface VariantAttributeValue {
  id: string;
  variantId: string;
  attributeValueId: string;
  attributeValue: AttributeValue & { attribute: Pick<Attribute, "id" | "name" | "slug"> };
}

export interface ProductVariant {
  id: string;
  productId: string;
  sku: string;
  barcode: string | null;
  size: string;
  sizeLabel: string | null;
  color: string;
  colorHex: string | null;
  price: string | null;
  compareAtPrice?: string | null;
  costPrice: string | null;
  stock: number;
  /** Admin product list only, fill-to-order products: what the variant can sell — filled bottles plus what can still be
   * made (docs/STOCK_HUB.md §3), uncapped. Absent for every other product, which sells `stock`. */
  sellable?: number;
  weight: string | null;
  isActive?: boolean;
  /** Ships free, overriding the product's freeDelivery for this variant. null/absent = follow the product. */
  freeDelivery?: boolean | null;
  /** Shown and sold as sold out whatever its stock (withMarkedSoldOut). */
  markedSoldOut?: boolean;
  /** Admin reads only: this variant's own selling rule; null/absent = the product's. */
  stockPolicy?: "TRACKED" | "UNLIMITED" | "BACKORDER" | null;
  imageId: string | null;
  /** The variant's own gallery, in display order (first = primary). */
  images?: { imageId: string; sortOrder: number }[];
  sortOrder: number;
  attributeValues?: VariantAttributeValue[];
}

export interface ProductImage {
  id: string;
  productId: string;
  url: string;
  altText: string | null;
  caption?: string | null;
  width?: number | null;
  height?: number | null;
  sortOrder: number;
}

export interface ActiveFlashSale {
  flashSaleId: string;
  flashSaleName: string;
  endsAt: string;
  discountType: "PERCENTAGE" | "FIXED";
  discountValue: string;
  flashPrice: string;
}

/** One variant's server-resolved price (canonical pricing engine): list → variant → live flash sale. */
export interface VariantPricing {
  list: number;
  selling: number;
  compareAt: number | null;
  flash: { flashSaleId: string; name: string; endsAt: string; discountType: "PERCENTAGE" | "FIXED"; discountValue: number; remaining: number | null } | null;
}

/** Server-resolved display prices of a product (PRICING_INVARIANTS §3). The storefront formats these; it never computes
 * a price itself. `from`/`to` span the active variants' current selling prices. */
export interface ProductPricing {
  currency: string;
  from: number;
  to: number;
  listFrom: number;
  compareAt: number | null;
  flash: VariantPricing["flash"];
  variants: Record<string, VariantPricing>;
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  description: string;
  shortDescription: string | null;
  labelName?: string | null;
  labelTag?: string | null;
  sortOrder: number;
  categoryId: string;
  category: Category;
  /** Admin reads only: extra categories the product is also listed in ("Also show in"). */
  additionalCategoryIds?: string[];
  /** Deprecated legacy enum mirror — use `typeId` / `resolved.type`. */
  productType: ProductType;
  typeId: string | null;
  attributes: Record<string, unknown> | null;
  brand: string | null;
  brandTier: "PREMIUM" | "PLATINUM" | "LUXURY";
  basePrice: string;
  compareAtPrice: string | null;
  costPrice: string | null;
  taxRate: string | null;
  trackInventory: boolean;
  /** Ships free (shipping waived when every line of a cart is free-delivery). */
  freeDelivery?: boolean;
  /** The whole product shown and sold as sold out whatever its stock (withMarkedSoldOut). */
  markedSoldOut?: boolean;
  /** Admin reads only: filled to order (attar) — stock is filled bottles, the shop also sells what the recipe can make
   * (docs/STOCK_HUB.md). Set by the stock go-live, not by the product form. */
  fillToOrder?: boolean;
  /** Admin reads only: how it sells past its shelf (sellsPastShelf). */
  stockPolicy?: "TRACKED" | "UNLIMITED" | "BACKORDER";
  /** Admin reads only: courier-note rules ticked on this product. */
  courierNoteRuleIds?: string[];
  lowStockThreshold: number;
  restockDate: string | null;
  isActive: boolean;
  status: ProductStatus;
  isFeatured: boolean;
  seoTitle: string | null;
  seoDescription: string | null;
  focusKeyword?: string | null;
  /** Admin reads only: search tags, stored normalized. */
  tags?: string[];
  ogTitle?: string | null;
  ogDescription?: string | null;
  ogImageUrl?: string | null;
  canonicalUrl?: string | null;
  carePresetId?: string | null;
  careOverride?: string[] | null;
  /** Editable composition lines (admin detail reads); the storefront gets `resolved.materials` instead. */
  materials?: { materialId: string | null; customName: string | null; percentage: number | null }[];
  /** Admin detail reads only. */
  completeness?: CompletenessResult;
  /** Admin detail reads: this product's own section overrides, its FAQ and hand-picked lists, and every section resolved
   * with where each value came from (so the editor can say "inherited from the template"). */
  sectionOverrides?: (SectionOverride & { sectionKey: string })[];
  sectionsResolved?: ResolvedSection[];
  faqs?: { question: string; answer: string }[];
  relations?: { kind: "RELATED" | "CROSS_SELL" | "UPSELL" | "FREQUENTLY_BOUGHT" | "RECOMMENDED"; productIds: string[]; products?: { id: string; name: string }[] }[];
  deletedAt: string | null;
  variants: ProductVariant[];
  images: ProductImage[];
  /** Present on detail reads (admin editor, storefront product page), computed server-side from the
   * product's type template. Absent on list rows. */
  resolved?: ProductResolvedView;
  /** Server-resolved prices on every storefront read (PDP, listings, search, homepage, flash feed). */
  pricing?: ProductPricing;
  /** Deprecated compat view of `pricing.flash` (its flashPrice is `pricing.from`). */
  activeFlashSale?: ActiveFlashSale | null;
  /** Server-derived availability on every storefront read (docs/STOREFRONT_READ_MODEL.md §4): stock state from the
   * canonical inventory state and the D5 rule — the storefront renders it, never recomputes it. */
  availability?: ProductAvailability;
  avgRating: number;
  reviewCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProductReview {
  id: string;
  productId: string;
  customerId: string;
  customerName: string;
  rating: number;
  title: string | null;
  body: string;
  /** Photo references (`/uploads/reviews/…`); resolve with resolveImageUrl. Empty when the review has none. */
  images: string[];
  status: "PENDING" | "APPROVED" | "REJECTED";
  isVerifiedPurchase: boolean;
  /** False when the owner asked not to quote this review on its own (landing-page highlight, homepage cards). */
  canFeature?: boolean;
  createdAt: string;
  updatedAt: string;
  product?: { id: string; name: string; slug: string };
  /** Admin list only: the reviewer's phone, for calling back about a low rating. */
  customer?: { phone: string | null };
}

export interface RatingBreakdown {
  average: number;
  count: number;
  counts: Record<"5" | "4" | "3" | "2" | "1", number>;
}

/** Public product-page signals — never fabricated, and never a number: the shop doesn't publish its traffic or sales
 * volume. Views and units sold are admin-only (ProductSalesSummary: totalViews, unitsSold). */
export interface UrgencySignals {
  /** Units sold in the last 7 days (same rule as the admin's unitsSold) ≥ current stock. */
  isFastSelling: boolean;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** listStorefrontProducts's result — a plain PaginatedResult plus a spelling-correction guess,
 * populated only when a text search came back completely empty (see product.service.ts). Kept as
 * its own type rather than widening the generic PaginatedResult, which every other paginated list
 * in the app (orders, customers, coupons, ...) also uses and has no business knowing about search. */
export interface StorefrontProductResult extends PaginatedResult<Product> {
  didYouMean?: string;
  /** Set on a text search: "related" when no product is named, categorised or tagged by the query, so the results only
   * mention it (or spell it similarly) — the storefront says so rather than calling them matches. */
  matchQuality?: SearchMatchQuality;
}

export type SearchMatchQuality = "exact" | "related";

/** Lightweight product shape for the search typeahead dropdown — not the full `Product`. */
export interface SearchSuggestionProduct {
  id: string;
  name: string;
  slug: string;
  price: number;
  imageUrl: string | null;
}

export interface SearchSuggestions {
  products: SearchSuggestionProduct[];
  /** Categories whose name matches the query (synonyms included), each a link to its page. */
  categories: { name: string; slug: string }[];
  /** Query completions — never a product or category already shown as its own row. */
  predictions: string[];
  didYouMean?: string;
  matchQuality?: SearchMatchQuality;
}

/** Live product/stock info for this line item, joined in only by the customer-scoped order-detail
 * lookup (powers "Reorder") — null when the variant/product no longer exists or is unavailable. */
export interface OrderItemLiveInfo {
  productId: string;
  productSlug: string;
  productName: string;
  imageUrl: string | null;
  price: number;
  maxStock: number;
}

export interface OrderItem {
  id: string;
  orderId: string;
  variantId: string;
  productNameSnapshot: string;
  skuSnapshot: string;
  sizeSnapshot: string;
  colorSnapshot: string;
  priceSnapshot: string;
  quantity: number;
  returnedQuantity: number;
  /** Units of this line already put back into stock (cancellation, return, trash, ...). */
  restockedQuantity: number;
  live?: OrderItemLiveInfo | null;
}

export interface ReturnRequest {
  id: string;
  orderId: string;
  customerId: string;
  reason: string;
  note: string | null;
  type: "RETURN" | "EXCHANGE";
  orderItemId: string | null;
  originalSizeSnapshot: string | null;
  originalColorSnapshot: string | null;
  requestedVariantId: string | null;
  requestedSizeSnapshot: string | null;
  requestedColorSnapshot: string | null;
  exchangeOrderId: string | null;
  /** Item-level return: what came back per line (admin-recorded). */
  lines?: ItemReturnLine[] | null;
  /** What the customer got back for this request, and how much. */
  compensation?: "STORE_CREDIT" | "REFUND" | "NONE" | null;
  compensationAmount?: string | number | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  adminNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** `items`: the order's lines, so approving a return can mark units that came back damaged. */
  order?: Pick<Order, "id" | "orderNumber" | "status" | "total" | "createdAt"> & Partial<Pick<Order, "customerName" | "customerPhone">> & {
    items?: Array<Pick<OrderItem, "id" | "productNameSnapshot" | "sizeSnapshot" | "colorSnapshot" | "quantity" | "restockedQuantity">>;
  };
  customer?: { name: string; email: string | null };
  exchangeOrder?: Pick<Order, "id" | "orderNumber" | "status" | "total" | "createdAt"> | null;
}

export interface ItemReturnLine {
  orderItemId: string;
  productName: string;
  size: string;
  color: string;
  quantity: number;
  restocked: number;
  writtenOff: number;
  /** Allocated value of these units (what the customer paid for them). */
  value: number;
}

/** POST /api/orders/:id/returns/preview — what recording the return would do. Every amount is server-derived. */
export interface ItemReturnPreview {
  currency: string;
  value: number;
  lines: ItemReturnLine[];
  items: Array<{
    orderItemId: string;
    productName: string;
    size: string;
    color: string;
    ordered: number;
    alreadyReturned: number;
    returnable: number;
    returning: number;
    keptAfter: number;
  }>;
  compensation: { storeCredit: number; refund: number };
  returnsEverything: boolean;
}

/** GET /api/return-requests/:id/exchange-preview — what approving the exchange would do. */
export interface ExchangePreview {
  currency: string;
  quantity: number;
  original: { orderItemId: string; productName: string; size: string; color: string; paidValue: number };
  replacement: { variantId: string; productName: string; size: string; color: string; value: number; inStock: boolean };
  amountDue: number;
  amountOwedBack: number;
  canCredit: boolean;
  canRefund: boolean;
}

/** One change to an order (GET …/modifications). */
export interface OrderModificationRecord {
  id: string;
  sequence: number;
  status: "APPLIED" | "AWAITING_PAYMENT" | "SUPERSEDED" | "CANCELLED" | "EXPIRED";
  initiatedBy: "CUSTOMER" | "ADMIN";
  by: string | null;
  reason: string | null;
  statusReason: string | null;
  previousTotal: number;
  newTotal: number;
  amountDue: number;
  amountCredited: number;
  expiresAt: string | null;
  appliedAt: string | null;
  createdAt: string;
}

export interface OrderStatusHistoryEntry {
  id: string;
  orderId: string;
  status: Order["status"];
  note: string | null;
  changedByAdminId: string | null;
  changedByAdmin: { name: string } | null;
  createdAt: string;
}

export interface Refund {
  id: string;
  orderId: string;
  paymentId: string | null;
  // Prisma Decimal serializes over JSON as a string, same convention as Order.total/subtotal/discount
  // below — not a number.
  amount: string;
  reason: string | null;
  method: string | null;
  status: "REQUESTED" | "COMPLETED";
  requestedByAdminId: string | null;
  requestedByAdmin?: { name: string } | null;
  completedByAdminId?: string | null;
  completedByAdmin?: { name: string } | null;
  completedAt: string | null;
  createdAt: string;
}

export type OrderPaymentStatus = "UNPAID" | "PARTIALLY_PAID" | "PAID" | "FAILED" | "REFUNDED" | "PARTIALLY_REFUNDED" | "CREDITED";

/** The order's payment position from the payment ledger (docs/PAYMENT_LEDGER.md §7) — every number is server-derived
 * by `derivePaymentPosition`; the web renders these and computes none of them. Money in major units. */
export interface OrderPaymentSummary {
  status: OrderPaymentStatus;
  currency: string;
  total: number;
  paid: number;
  refunded: number;
  refundPending: number;
  /** Money owed back that went to the customer's store balance instead of a refund. */
  credited: number;
  /** Of `paid`, the part paid from the customer's store balance (STORE_CREDIT settlements). */
  paidFromStoreCredit: number;
  netPaid: number;
  amountDue: number;
  /** What the courier collects at the door (balance due of an open COD order). */
  codToCollect: number;
  /** The most a new refund may be. */
  refundable: number;
  /** Money owed back to the customer (cancelled/returned: everything received; otherwise an overpayment). */
  refundDue: number;
  overpaid: number;
  /** Σ return charges received (docs/PAYMENT_LEDGER.md §5a) — courier cost recovered, outside every figure above. */
  returnCharge: number;
  payments: Array<{
    id: string;
    provider: "SSLCOMMERZ" | "EPS_PG" | "COD" | "MANUAL" | "STORE_CREDIT";
    /** VOIDED: entered by mistake and cancelled — counts nowhere. */
    status: "SUCCEEDED" | "FAILED" | "VOIDED";
    voidReason?: string | null;
    /** RETURN_CHARGE: a refused parcel's return charge, not order money (§5a). */
    purpose: "ORDER" | "RETURN_CHARGE";
    amount: number;
    note: string | null;
    backfilled: boolean;
    settledAt: string;
    recordedBy: string | null;
  }>;
  refunds: Array<{
    id: string;
    status: "REQUESTED" | "COMPLETED";
    amount: number;
    reason: string | null;
    method: string | null;
    requestedBy: string | null;
    completedBy: string | null;
    completedAt: string | null;
    createdAt: string;
  }>;
  /** Store-credit entries issued from this order's money (cancellation, modification, return, exchange, refund-to-credit). */
  credits: Array<{ id: string; type: StoreCreditEntryType; amount: number; reason: string; createdAt: string; createdBy: string | null }>;
}

export type StoreCreditEntryType =
  | "CANCELLATION"
  | "ORDER_MODIFICATION"
  | "RETURN"
  | "EXCHANGE"
  | "REFUND_TO_CREDIT"
  | "ORDER_PAYMENT"
  | "ORDER_PAYMENT_RELEASED";

/** A customer's store balance (docs/ORDER_ADJUSTMENTS.md §4): derived from the ledger, never stored as a number. */
export interface StoreCreditSummary {
  currency: string;
  balance: number;
  entries: Array<{
    id: string;
    type: StoreCreditEntryType;
    amount: number;
    reason: string;
    orderId: string | null;
    orderNumber: string | null;
    createdAt: string;
  }>;
}

export interface OrderModificationLineChange {
  variantId: string;
  productName: string;
  size: string;
  color: string;
  previousQuantity: number;
  newQuantity: number;
  /** The unit price the new units are charged at (kept units keep their original price). */
  unitPrice: number | null;
}

/** What a modification would do — shown and confirmed before it is applied. Every number is server-derived. */
export interface OrderModificationPreview {
  orderId: string;
  orderNumber: string;
  currency: string;
  added: OrderModificationLineChange[];
  removed: OrderModificationLineChange[];
  changed: OrderModificationLineChange[];
  addressChanged: boolean;
  previous: { subtotal: number; discount: number; shippingFee: number; shippingCharged: number; total: number };
  next: { subtotal: number; discount: number; shippingFee: number; shippingCharged: number; total: number };
  difference: { merchandise: number; discount: number; shipping: number; total: number };
  coupon: { code: string | null; kept: boolean; note: string | null };
  shippingWaivedReason: "COUPON" | "FREE_DELIVERY" | "FREE_OVER" | null;
  /** What the customer has paid toward this order so far (net of refunds and credits). */
  paid: number;
  /** > 0: must be paid before an online-paid order's change takes effect (or is collected on delivery for COD). */
  amountToPay: number;
  /** > 0: goes to the customer's store balance when the change is applied. */
  amountCredited: number;
  /** AWAITING_PAYMENT when the change only takes effect once `amountToPay` is paid. */
  outcome: "APPLY" | "AWAITING_PAYMENT";
  warnings: string[];
  previewToken: string;
}

export type PaymentLinkStatus = "ACTIVE" | "USED" | "EXPIRED" | "CANCELLED";

export interface PaymentLinkDto {
  id: string;
  orderId: string;
  purpose: "ORDER_BALANCE" | "MODIFICATION" | "DELIVERY_ADVANCE";
  amount: number;
  currency: string;
  status: PaymentLinkStatus;
  statusReason: string | null;
  expiresAt: string;
  createdAt: string;
  usedAt: string | null;
  cancelledAt: string | null;
  createdBy: string | null;
  /** The shareable URL — only while the link is ACTIVE. */
  url: string | null;
  attempts: Array<{ id: string; provider: string; status: string; amount: number | null; createdAt: string }>;
}

/** What the public payment page shows: enough to recognise the order, nothing more. */
export interface PublicPaymentLinkView {
  status: PaymentLinkStatus;
  orderNumber: string;
  customerFirstName: string;
  currency: string;
  amount: number;
  orderTotal: number;
  expiresAt: string;
  purpose: "ORDER_BALANCE" | "MODIFICATION" | "DELIVERY_ADVANCE";
  items: Array<{ name: string; size: string; color: string; quantity: number }>;
  providers: Array<"SSLCOMMERZ" | "EPS_PG">;
}

export interface Order {
  id: string;
  /** Customer order list only: the first line's product photo. */
  previewImageUrl?: string | null;
  orderNumber: string;
  customerId: string | null;
  status:
    | "PENDING"
    | "CONFIRMED"
    | "PROCESSING"
    | "PACKED"
    | "SHIPPED"
    | "DELIVERED"
    | "PARTIALLY_DELIVERED"
    | "CANCELLED"
    | "RETURNED"
    | "REFUNDED";
  paymentMethod: "COD" | "SSLCOMMERZ" | "EPS_PG";
  paymentStatus: OrderPaymentStatus;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string;
  /** A second number the courier can call. */
  altPhone?: string | null;
  shippingDivision: string;
  shippingDistrict: string;
  shippingArea: string;
  shippingAddressLine: string;
  /** The size finder snapshot when the shopper used it (sizeAssistSchema); null otherwise. */
  sizeAssist?: import("./schemas/order").SizeAssist | null;
  subtotal: string;
  discount: string;
  shippingFee: string;
  /** Delivery was waived (free delivery, a coupon, free over an amount): `shippingFee` keeps the zone's fee, the customer
   * paid none of it. Null on orders from before it was recorded. */
  shippingWaived?: boolean | null;
  priceAdjustment: string;
  total: string;
  couponId: string | null;
  bundleId: string | null;
  bundleDiscount: string;
  notes: string | null;
  adminNotes: string | null;
  /** Staff's own courier note (null = built from the courier-note rules); admin reads only. */
  courierNote?: string | null;
  /** The note the courier was sent at booking; admin reads only. */
  courierNoteSent?: string | null;
  /** Admin order reads only: the courier note to print on the shipping label (what was sent, or what would be sent now). */
  courierNoteForLabel?: string | null;
  trackingNumber: string | null;
  carrier: string | null;
  courierConsignmentId: string | null;
  /** Name, phone or address changed after booking: the courier still has the old ones until staff tell it. */
  courierUpdateNeeded?: boolean;
  courierUpdateNote?: string | null;
  courierUpdateAt?: string | null;
  courierStatus: string | null;
  courierTrackingLink: string | null;
  courierBookedAt: string | null;
  courierStatusSyncedAt: string | null;
  courierSyncError: string | null;
  /** Booked on a courier account this store can't read: never checked automatically, its status is set by hand. */
  courierExternal?: boolean;
  /** Admin reads only: what Steadfast reported the rider collected on a partial delivery (PAYMENT_LEDGER §5b). */
  courierCollectedAmount?: string | null;
  courierCollectedAt?: string | null;
  /** Admin reads only (PAYMENT_LEDGER §5c–§5d): the COD the parcel was booked with, what Steadfast last said it is, and a
   * delivered order waiting for someone to say why less was collected. */
  courierCodBooked?: string | null;
  courierCodNow?: string | null;
  /** Courier bridge (docs/COURIER_BRIDGE.md), admin reads: what the Steadfast panel must still show for "tell the courier"
   * to clear by itself, the return progress, and the courier's cancel request (verify 3 = approved). */
  courierUpdateExpect?: { cod?: number; phone?: string; address?: true; name?: true; note?: true; manual?: true; at: string } | null;
  courierReturnStatus?: string | null;
  courierReturnStatusAt?: string | null;
  courierCancelNote?: string | null;
  courierCancelVerify?: number | null;
  courierCancelRequestAt?: string | null;
  doorShortfallAt?: string | null;
  doorDecision?: string | null;
  partialDeliveryReconciledAt: string | null;
  /** Physical facts (Order Operations phase 4): handed to the courier, back with us, inspected. Admin reads. */
  handedOverAt?: string | null;
  receivedBackAt?: string | null;
  returnInspectedAt?: string | null;
  /** Items counted on the shelf after the parcel was scanned back (the order page only). */
  countedSince?: { at: string; orderItemIds: string[] } | null;
  followUpAt: string | null;
  callAttempts: number;
  /** Order hold (docs/ORDER_HOLD.md): the customer asked us to wait until this date. Admin reads. */
  holdUntil?: string | null;
  /** Scheduled: the day the customer wants it ("YYYY-MM-DD"); holdUntil is then the send morning. */
  holdDeliverOn?: string | null;
  holdReason?: string | null;
  /** The store's own words for the hold reason, as they were when it was picked. */
  holdReasonLabel?: string | null;
  /** The store's own tags (docs/OWN_TAGS.md) — admin list and order page only. */
  ownTags?: OwnTagChip[];
  /** The store's own fields (docs/OWN_FIELDS.md): on a list only those shown there. Staff pages only. */
  ownFields?: OwnFieldShown[];
  /** Of those, the ones the store prints on the invoice. One order only; the customer gets these too. */
  invoiceFields?: InvoiceField[];
  /** Tags on the customer, shown on the admin order page. */
  customerOwnTags?: OwnTagChip[];
  holdNote?: string | null;
  holdStartedAt?: string | null;
  /** The hold gave this order's units back to stock; ending it takes them back. */
  holdStockReleased?: boolean;
  holdCount?: number;
  statusHistory: OrderStatusHistoryEntry[];
  items: OrderItem[];
  returnRequests?: ReturnRequest[];
  /** Admin order detail / bulk label fetch only — the payment ledger position (Phase 4). */
  payment?: OrderPaymentSummary;
  /** Admin order detail only — courier-loss ledger rows (post-booking cancellation, partial return). */
  courierLosses?: CourierLossEntry[];
  /** Admin order detail only — set when this order is the free replacement created by an approved exchange. */
  exchangeOf?: { returnRequestId: string; order: Pick<Order, "id" | "orderNumber"> } | null;
  /** Admin order detail only — the customer's cached courier delivery score (null until checked). */
  deliveryScore?: DeliveryScore | null;
  /** Admin order detail only — this phone's past courier checks, newest first (the Courier record trend). */
  courierChecks?: CourierCheckPoint[];
  /** Admin order detail only — finished, nothing left to do: listed in Order history, not the daily work list. */
  inHistory?: boolean;
  /** Admin list + detail — another open order from the same phone within 48 hours, if any (findPossibleDuplicates). */
  possibleDuplicateOf?: { id: string; orderNumber: string; withinHours?: number } | null;
  /** Admin list + detail — where the order came from (order-source.ts); null when nothing is known. */
  source?: import("./order-source").OrderSource | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** When the order last moved to a new status (set by a database trigger). */
  statusChangedAt?: string;
}

export interface CourierLossEntry {
  id: string;
  amount: string;
  reason: "CANCELLED_POST_BOOKING" | "PARTIAL_RETURN";
  createdAt: string;
}

/** What the admin orders list table shows in its Product column — the first line item plus how
 * many more, so the table can name/link the product without paying for a full items+images join
 * on every row. `productId`/`productSlug`/`imageUrl` are null when the underlying variant or
 * product no longer exists (e.g. deleted since the order was placed). */
export interface OrderListItemSummary {
  totalItems: number;
  /** Null only if the order somehow has zero line items. */
  firstItem: {
    name: string;
    size: string;
    color: string;
    quantity: number;
    productId: string | null;
    productSlug: string | null;
    imageUrl: string | null;
  } | null;
}

/** Cached Steadfast fraud_check result for the order's customer — refreshed on demand via the
 * "Check delivery score" bulk action on the admin order list, never on a schedule. Null until an
 * admin has checked at least once for this customer's phone. */
export interface DeliveryScore {
  /** 0-100, or null when totalParcels is 0 — no delivery history yet, not the same as a bad score. */
  successRate: number | null;
  /** Exact delivered + cancelled when Steadfast gave the counts; otherwise the lower bound of volumeRange. */
  totalParcels: number;
  /** Exact counts — on checks before 2026-09-27 and again from 2026-12-08 (Steadfast publishes them again); null between. */
  successParcels: number | null;
  cancelledParcels: number | null;
  /** From Steadfast's newer score endpoint; null on older checks. */
  cancellationRate: number | null;
  /** e.g. "2" or "25+". */
  volumeRange: string | null;
  fraudReports: number | null;
  /** Steadfast's return ratio, whether it calls the reports doubtful, and the report categories (2026-12-08; null/[] before). */
  returnRate?: number | null;
  doubtfulReports?: boolean | null;
  fraudCategories?: FraudCategory[];
  /** Parcels with other couriers (Pathao, Paperfly…) from the cross-courier lookup; missing or [] = nothing known. */
  otherCouriers?: OtherCourierRecord[];
  checkedAt: string;
}

/** One stored Steadfast check of a phone (CourierScoreCheck), for the Courier record card's trend. */
export interface CourierCheckPoint {
  successRate: number | null;
  totalParcels: number;
  fraudReports: number;
  checkedAt: string;
}

export interface AdminOrderListItem extends Order {
  itemsSummary: OrderListItemSummary;
  deliveryScore: DeliveryScore | null;
  /** Another open order from the same phone within 48 hours (findPossibleDuplicates), if any. */
  possibleDuplicateOf: { id: string; orderNumber: string; withinHours?: number } | null;
}

export interface FlashSaleItem {
  id: string;
  flashSaleId: string;
  productId: string;
  product?: Product;
  discountType: "PERCENTAGE" | "FIXED";
  discountValue: string;
  stockLimit: number | null;
}

export interface FlashSale {
  id: string;
  name: string;
  startsAt: string;
  endsAt: string;
  /** The admin's switch. */
  enabled: boolean;
  /** Derived: enabled and inside its window right now (maintained by the server). */
  isActive: boolean;
  bannerImageUrl: string | null;
  items: FlashSaleItem[];
  createdAt: string;
  updatedAt: string;
}

export interface CouponProduct {
  id: string;
  couponId: string;
  productId: string;
  product?: Product;
}

export interface CouponCategory {
  id: string;
  couponId: string;
  categoryId: string;
  category?: Category;
}

export interface Coupon {
  id: string;
  code: string;
  type: "PERCENTAGE" | "FIXED" | "FREE_SHIPPING";
  value: string | null;
  scope: "ALL_PRODUCTS" | "SPECIFIC_PRODUCTS" | "SPECIFIC_CATEGORIES";
  products: CouponProduct[];
  categories: CouponCategory[];
  minOrderAmount: string | null;
  maxDiscountAmount: string | null;
  minQuantity: number | null;
  usageLimit: number | null;
  usedCount: number;
  perCustomerLimit: number | null;
  firstOrderOnly: boolean;
  startsAt: string | null;
  expiresAt: string | null;
  description: string | null;
  isActive: boolean;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BundleSuggestion {
  id: string;
  bundleId: string;
  categoryId: string;
  category: Category;
  sortOrder: number;
}

export interface Bundle {
  id: string;
  name: string;
  anchorCategoryId: string;
  anchorCategory: Category;
  discountType: "PERCENTAGE" | "FIXED";
  discountValue: string;
  minSuggestedCategories: number;
  isActive: boolean;
  sortOrder: number;
  suggestions: BundleSuggestion[];
  createdAt: string;
  updatedAt: string;
}

/** Bundle + the live products (drawn from its suggestion categories) for a given anchor product's PDP. */
export interface BundleForProduct {
  bundle: Bundle;
  suggestedProducts: Product[];
}

/** One candidate bundle's standing against the current cart — `eligible` tells whether `discount`
 * is actually unlocked; `missingCategories` are the suggestion categories still needed. */
export interface BundleMatch {
  bundle: Bundle;
  matchedCategoryIds: string[];
  missingCategories: Category[];
  eligible: boolean;
  discount: number;
}

/** The best already-unlocked bundle discount for the cart (if any) plus the closest "add one
 * more thing" nudge (if any) — the cart/checkout preview response. */
export interface BundleCartPreview {
  eligible: BundleMatch | null;
  nearMiss: BundleMatch | null;
}

export interface Redirect {
  id: string;
  fromPath: string;
  toPath: string;
  statusCode: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Address {
  id: string;
  customerId: string;
  label: string | null;
  fullName: string;
  phone: string;
  division: string;
  district: string;
  area: string;
  addressLine: string;
  isDefault: boolean;
  createdAt: string;
}

/** One order as the account home shows it — a compact card, not the full order (GET /customers/me/summary). */
export interface AccountOrderCard {
  id: string;
  orderNumber: string;
  status: Order["status"];
  createdAt: string;
  total: number;
  /** Units across all lines. */
  itemCount: number;
  lineCount: number;
  firstItemName: string | null;
  /** First line's product photo, when the product still exists. */
  imageUrl: string | null;
  courierTrackingLink: string | null;
}

/** Everything the account home needs, in one request (docs/ACCOUNT_HOME.md). */
export interface AccountSummary {
  currency: string;
  orderCount: number;
  /** The newest order still on its way (pending → shipped), or null. */
  activeOrder: AccountOrderCard | null;
  /** Up to three other recent orders, newest first. */
  recentOrders: AccountOrderCard[];
  storeBalance: number;
  rewardPoints: number;
  couponCount: number;
  wishlistCount: number;
  pendingReturns: number;
  defaultAddress: Address | null;
  memberSince: string;
}

export interface Customer {
  id: string;
  name: string;
  // Nullable — a guest checkout with only a phone number still creates a Customer row.
  email: string | null;
  emailVerifiedAt: string | null;
  phone: string | null;
  /** Phase 11: set once an OTP to this phone succeeded — only then is the phone a login identifier. */
  phoneVerifiedAt?: string | null;
  smsMarketingOptIn: boolean;
  emailMarketingOptIn: boolean;
  rewardPoints: number;
  createdAt: string;
  updatedAt: string;
}

export interface RewardPointsEntry {
  id: string;
  customerId: string;
  points: number;
  reason: string;
  orderId: string | null;
  createdAt: string;
}

export interface WishlistItem {
  id: string;
  customerId: string;
  productId: string;
  product: Product;
  createdAt: string;
}

export interface FavoriteProduct {
  /** Null when every variant bought has since been deleted. */
  productId: string | null;
  name: string;
  /** Units bought across every size/colour of the product. */
  quantity: number;
}

export interface CustomerPurchaseAnalytics {
  totalOrders: number;
  deliveredOrders: number;
  cancelledOrders: number;
  /** Percent of orders (0-100) that ended up RETURNED. */
  returnRate: number;
  averageOrderValue: number;
  lifetimeSpend: number;
}

export interface CustomerSmsHistoryEntry {
  id: string;
  campaignId: string;
  campaignName: string;
  body: string;
  status: "PENDING" | "SENT" | "FAILED";
  sentAt: string | null;
  error: string | null;
  createdAt: string;
}

export interface CustomerTimelineEntry {
  type: "ORDER" | "POINTS" | "SMS";
  date: string;
  label: string;
  detail?: string;
}

/** Admin-only fields layered on top of the public Customer shape — never returned from
 * customer-facing endpoints (me/register/login), only from the /admin/* routes below. */
interface AdminCustomerFields {
  adminNotes: string | null;
  isBlocked: boolean;
  codRisk: boolean;
  totalOrders: number;
  totalSpent: number;
  lastOrderAt: string | null;
  district: string | null;
  tags: CustomerTag[];
  /** Set by hand (docs/OWN_TAGS.md); `tags` are worked out from the orders. */
  ownTags?: OwnTagChip[];
  /** The store's own fields (docs/OWN_FIELDS.md). */
  ownFields?: OwnFieldShown[];
}

export interface AdminCustomerListItem extends Customer, AdminCustomerFields {
  lastSmsSentAt: string | null;
}

export interface AdminCustomerDetail extends Customer, AdminCustomerFields {
  addresses: Address[];
  orders: Order[];
  wishlistItems: (Omit<WishlistItem, "product"> & { product: Pick<Product, "id" | "name" | "slug"> })[];
  pointsLedger: RewardPointsEntry[];
  /** Explainable reasons the SUSPICIOUS tag fired (fake-looking phone, high cancel rate, repeated
   * courier holds) — empty when clean. See computeRiskSignals in the API's customer.service.ts. */
  riskSignals: string[];
  favoriteProducts: FavoriteProduct[];
  purchaseAnalytics: CustomerPurchaseAnalytics;
  smsHistory: CustomerSmsHistoryEntry[];
  timeline: CustomerTimelineEntry[];
  /** The latest stored Steadfast score (null until checked) and the phone's past checks, newest first (2026-12-08). */
  deliveryScore?: DeliveryScore | null;
  courierChecks?: CourierCheckPoint[];
}

export interface SmsTemplate {
  id: string;
  name: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerStats {
  totalCustomers: number;
  newToday: number;
  newThisMonth: number;
  repeatCustomers: number;
  lifetimeRevenue: number;
  vipCustomers: number;
  suspiciousCount: number;
  codRiskCount: number;
  blockedCount: number;
  oneTimeBuyers: number;
  inactive30: number;
  inactive60: number;
  inactive90: number;
}

export interface StoreSettings {
  /** D10 — from the TaxSetting authority. */
  shippingTaxable?: boolean;
  id: string;
  storeName: string;
  tagline: string | null;
  labelTagline?: string | null;
  /** Read it with readLabelWording (label-wording.ts): the stored value is checked again on the way out. */
  labelWording?: unknown;
  /** How the printed papers look — read it with readPaperDesigns. */
  paperDesign?: unknown;
  /** What New order asks for — read it with readNewOrderForm. */
  newOrderForm?: unknown;
  /** What staff call each order status — read it with readStatusWords. */
  orderStatusWords?: unknown;
  logoUrl: string | null;
  logoOnDarkUrl: string | null;
  faviconUrl: string | null;
  ogImageUrl: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  newsletterHeading: string | null;
  newsletterText: string | null;
  currency: string;
  /** IANA timezone of the store's business day (Phase 5/7). */
  timezone: string;
  contactEmail: string | null;
  contactPhone: string | null;
  shippingFeeDhaka: string;
  shippingFeeOutsideDhaka: string;
  courierReturnFeeDhaka: string;
  courierReturnFeeOutsideDhaka: string;
  taxEnabled: boolean;
  defaultTaxRate: string | null;
  rewardPointsPerCurrency: string;
  whatsappMessage: string | null;
  whatsappLabel: string;
  callEnabled: boolean;
  callLabel: string;
  liveChatEnabled: boolean;
  productionEnabled: boolean;
  /** ERP OS W3: owner-switchable feature id → on/off; absent = installation default. */
  featureOverrides: Record<string, boolean>;
  liveChatLabel: string;
  tawkPropertyId: string | null;
  tawkWidgetId: string | null;
  paymentMethodsImageUrl: string | null;
  codEnabled: boolean;
  onlinePaymentEnabled: boolean;
  epsPaymentEnabled: boolean;
  googleSiteVerification: string | null;
  /** Phase 12 identity fields (StoreSetting is the identity owner). Each is null until the store sets it. */
  legalName: string | null;
  addressLine: string | null;
  addressCity: string | null;
  addressRegion: string | null;
  addressPostalCode: string | null;
  /** ISO 3166-1 alpha-2. */
  addressCountry: string | null;
  legalJurisdiction: string | null;
  supportHours: string | null;
  /** Phase 5 store policy (store-policy.ts) — each null until the store states it. */
  returnWindowDays: number | null;
  /** RETURN: the store states an N-day return window. EXCHANGE: exchange only (size exchange, defects at the store's cost). */
  returnPolicyKind: "RETURN" | "EXCHANGE";
  returnConditions: string | null;
  handlingDaysMin: number | null;
  handlingDaysMax: number | null;
  /** Confirmation calls (Order Operations phase 3): unanswered calls before escalation, hours before an unconfirmed order
   * escalates, minutes to the 1st/2nd retry, store-local hour of the next-day retry. */
  confirmationMaxUnreached?: number;
  confirmationEscalateHours?: number;
  confirmationRetryMinutes?: number;
  confirmationNextDayHour?: number;
  confirmationFreshMinutes?: number;
  confirmationLinkWaitMinutes?: number;
  confirmationCancelUnreached?: boolean;
  /** The order a category and "All products" open in. */
  defaultProductSort?: "newest" | "best_selling";
  /** When the "shipped" SMS goes: at courier booking (default) or at the dispatch (handover) scan. */
  shippedSmsTrigger?: "BOOKING" | "HANDOVER";
  /** Courier automation (phase 5): days before a parcel is stuck in transit / a return overdue. */
  stuckInTransitDays?: number;
  returnNotBackDays?: number;
  parcelCheckDays?: number;
  /** When the store warns staff (alert-numbers.ts). */
  codPendingHours?: number;
  duplicateOrderHours?: number;
  courierUnpaidDays?: number;
  exchangeItemBackDays?: number;
  reorderWithinDays?: number;
  runOutDays?: number;
  /** When a purchase asks for the unit count on the bill (bill-check.ts). */
  billUnitsCheck?: string;
  /** Days after delivery staff accept an exchange without giving a reason. */
  exchangeDaysCustomer?: number;
  exchangeDaysOurs?: number;
  /** Phase 12 D-4 (derived, read-only): which online gateways this deployment can actually use. Checkout offers a gateway
   * only when the store's own toggle is on AND this is true. Absent on old API responses → treated as available. */
  onlineGateways?: { SSLCOMMERZ: boolean; EPS_PG: boolean };
  /** Pixel / sign-in / push ids saved in Settings › Integrations (blank = not set there). The web app overlays them on its
   * own environment with mergePublicIntegrationIds. Absent on old API responses. */
  integrationIds?: PublicIntegrationIds;
  /** Storefront Studio → Site design, as published (null = the theme as designed). */
  storefrontDesign?: StorefrontDesign | null;
  updatedAt: string;
}

export interface SmsNotificationSettings {
  id: string;
  adminAlertPhones: string;
  adminOrderAlertEnabled: boolean;
  adminDailyBriefEnabled: boolean;
  adminWeeklyReportEnabled: boolean;
  adminMonthlyReportEnabled: boolean;
  customerReviewRequestEnabled: boolean;
  customerSelfConfirmEnabled: boolean;
  customerOrderPlacedEnabled: boolean;
  customerOrderConfirmedEnabled: boolean;
  customerOrderShippedEnabled: boolean;
  customerOrderDeliveredEnabled: boolean;
  customerOrderCancelledEnabled: boolean;
  customerPaymentConfirmedEmailEnabled: boolean;
  customerOrderPlacedTemplate: string | null;
  customerOrderConfirmedTemplate: string | null;
  customerOrderShippedTemplate: string | null;
  customerOrderDeliveredTemplate: string | null;
  customerOrderCancelledTemplate: string | null;
  updatedAt: string;
}

/** Named "...Option" since "PaymentMethod" is already the COD/SSLCOMMERZ enum type exported from
 * schemas/order.ts. */
export interface PaymentMethodOption {
  id: string;
  name: string;
  logoUrl: string | null;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface SocialLink {
  id: string;
  platform: "FACEBOOK" | "INSTAGRAM" | "YOUTUBE" | "TIKTOK" | "LINKEDIN" | "X" | "WHATSAPP" | "OTHER";
  url: string;
  label: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationEntry {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  adminId: string | null;
  admin: { name: string; email: string } | null;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface Banner {
  id: string;
  placement: "HERO_CAROUSEL" | "PROMO_STRIP";
  imageUrl: string;
  mobileImageUrl: string | null;
  linkUrl: string | null;
  title: string | null;
  subtitle: string | null;
  altText: string | null;
  sortOrder: number;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HomepageSection {
  id: string;
  type: HomepageSectionType;
  sortOrder: number;
  isActive: boolean;
  config: Record<string, unknown>;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PushSubscriptionSummary {
  id: string;
  endpoint: string;
  createdAt: string;
}

export interface Segment {
  id: string;
  name: string;
  filter: { type: string };
  createdAt: string;
  updatedAt: string;
}

export interface CampaignRecipientCounts {
  PENDING: number;
  SENT: number;
  FAILED: number;
}

export interface Campaign {
  id: string;
  name: string;
  channel: "EMAIL" | "SMS" | "PUSH";
  status: "DRAFT" | "SCHEDULED" | "SENDING" | "SENT" | "FAILED";
  subject: string | null;
  body: string;
  segmentId: string | null;
  segment: Segment | null;
  scheduledAt: string | null;
  sentAt: string | null;
  recipientCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CampaignDetail extends Campaign {
  recipientCounts: CampaignRecipientCounts;
}

export interface Feedback {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  subject: string;
  message: string;
  readAt: string | null;
  createdAt: string;
}

/** Settings › All rules: what each store setting started as, who changed it last, and the last change on the list pages. */
export interface SettingsOverview {
  originals: Record<string, unknown>;
  /** By setting. `by` is null when the system did it or the person is gone. */
  lastChange: Record<string, { by: string | null; at: string }>;
  /** By config scope: reasons, tags, zones, rules… */
  places: Record<string, { by: string | null; at: string }>;
}
