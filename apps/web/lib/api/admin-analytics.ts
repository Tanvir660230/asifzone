import type { CourierTrustLevel } from "@clothing-brand/shared";
import { apiFetch } from "../api-client";
import { publicApiUrl } from "../runtime-config";

export interface DashboardSummary {
  revenue30d: number;
  orders30d: number;
  revenuePrev30d: number;
  ordersPrev30d: number;
  pendingOrders: number;
  lowStockCount: number;
  aov30d: number;
  aovPrev30d: number;
  uniqueVisitors30d: number;
  uniqueVisitorsPrev30d: number;
  courierLoss30d: number;
  courierLossCount30d: number;
}

export interface RevenuePoint {
  date: string;
  revenue: number;
  orders: number;
}

export interface OrderStatusCount {
  status: string;
  count: number;
}

export interface TopProduct {
  name: string;
  quantitySold: number;
  revenue: number;
  productId: string | null;
  imageUrl: string | null;
}

export interface LowStockVariant {
  id: string;
  sku: string;
  size: string;
  color: string;
  colorHex: string | null;
  stock: number;
  image: { url: string } | null;
  product: { id: string; name: string; slug: string; images: { url: string }[] };
}

export function getSummary() {
  return apiFetch<DashboardSummary>("/api/analytics/summary");
}

export function getRevenueSeries(days = 30) {
  return apiFetch<{ series: RevenuePoint[] }>(`/api/analytics/revenue?days=${days}`);
}

export function getOrderStatusCounts() {
  return apiFetch<{ counts: OrderStatusCount[] }>("/api/analytics/order-status");
}

export function getTopProducts(days = 30, limit = 5) {
  return apiFetch<{ products: TopProduct[] }>(`/api/analytics/top-products?days=${days}&limit=${limit}`);
}

export function getLowStock() {
  return apiFetch<{ variants: LowStockVariant[] }>("/api/analytics/low-stock");
}

export interface MostViewedProduct {
  id: string;
  name: string;
  slug: string;
  views: number;
}

export function getMostViewedProducts(days = 30, limit = 10) {
  return apiFetch<{ products: MostViewedProduct[] }>(`/api/analytics/most-viewed-products?days=${days}&limit=${limit}`);
}

export interface VisitorPoint {
  date: string;
  visitors: number;
  pageViews: number;
}

export function getVisitorSeries(days = 30, dateFrom?: Date, dateTo?: Date) {
  return apiFetch<{ series: VisitorPoint[] }>(`/api/analytics/visitors${windowParams({ days, dateFrom, dateTo })}`);
}

export interface TrendingProduct {
  id: string;
  name: string;
  slug: string;
  recentViews: number;
  priorViews: number;
  growthPct: number;
}

export function getTrendingProducts(limit = 10) {
  return apiFetch<{ products: TrendingProduct[] }>(`/api/analytics/trending-products?limit=${limit}`);
}

export interface SearchAnalytics {
  topQueries: Array<{ query: string; count: number }>;
  totalSearches: number;
  zeroResultSearches: number;
  zeroResultRate: number;
}

export function getSearchAnalytics(days = 30, limit = 10) {
  return apiFetch<SearchAnalytics>(`/api/analytics/search?days=${days}&limit=${limit}`);
}

export interface CartAbandonmentSummary {
  cartCount: number;
  potentialRevenue: number;
}

export function getCartAbandonment() {
  return apiFetch<CartAbandonmentSummary>("/api/analytics/cart-abandonment");
}

export interface AbandonedCart {
  cartId: string;
  customerId: string;
  name: string;
  phone: string | null;
  smsMarketingOptIn: boolean;
  /** Has a phone and opted in to marketing SMS — the only carts a reminder will go to. */
  reachable: boolean;
  itemCount: number;
  value: number;
  firstItemName: string | null;
  updatedAt: string;
  reminderSentAt: string | null;
}

export function listAbandonedCarts(limit = 50) {
  return apiFetch<{ carts: AbandonedCart[] }>(`/api/analytics/abandoned-carts?limit=${limit}`);
}

/** Reminder SMS to the chosen carts' customers — the server sends only to opted-in ones still abandoned, and counts the rest as skipped. */
export function remindAbandonedCarts(customerIds: string[], body: string) {
  return apiFetch<{ sent: number; failed: number; skipped: number }>("/api/analytics/abandoned-carts/remind", {
    method: "POST",
    body: { customerIds, body },
  });
}

export interface CustomerInsights {
  totalCustomers: number;
  returningCustomers: number;
  returningRate: number;
  avgClv: number;
}

export function getCustomerInsights() {
  return apiFetch<CustomerInsights>("/api/analytics/customer-insights");
}

export interface CohortRetentionPoint {
  monthOffset: number;
  activeCustomers: number;
  retentionPct: number;
}

export interface CohortRetention {
  cohortMonth: string;
  cohortSize: number;
  retention: CohortRetentionPoint[];
}

export function getCohortRetention() {
  return apiFetch<{ cohorts: CohortRetention[] }>("/api/analytics/cohort-retention");
}

export interface CategoryOrBrandStat {
  name: string;
  quantitySold: number;
  revenue: number;
}

export function getTopCategories(days = 30, limit = 10) {
  return apiFetch<{ categories: CategoryOrBrandStat[] }>(`/api/analytics/top-categories?days=${days}&limit=${limit}`);
}

export function getTopBrands(days = 30, limit = 10) {
  return apiFetch<{ brands: CategoryOrBrandStat[] }>(`/api/analytics/top-brands?days=${days}&limit=${limit}`);
}

export interface ConversionFunnel {
  totalSessions: number;
  bouncedSessions: number;
  convertedSessions: number;
  conversionRate: number;
  bounceRate: number;
}

export function getConversionFunnel(days = 30, dateFrom?: Date, dateTo?: Date) {
  return apiFetch<ConversionFunnel>(`/api/analytics/funnel${windowParams({ days, dateFrom, dateTo })}`);
}

export interface TrafficSource {
  channel?: string;
  paid?: boolean;
  source: string;
  sessions: number;
}

export function getTrafficSources(days = 30, limit = 10, dateFrom?: Date, dateTo?: Date) {
  return apiFetch<{ sources: TrafficSource[] }>(`/api/analytics/traffic-sources${windowParams({ days, limit, dateFrom, dateTo })}`);
}

export interface CampaignStat {
  campaign: string;
  orders: number;
  revenue: number;
}

export function getCampaignPerformance(days = 30, limit = 10) {
  return apiFetch<{ campaigns: CampaignStat[] }>(`/api/analytics/campaigns?days=${days}&limit=${limit}`);
}

export function getActiveVisitors() {
  return apiFetch<{ count: number }>("/api/analytics/active-visitors");
}

export interface HeatmapCell {
  dow: number;
  hour: number;
  count: number;
}

export function getTrafficHeatmap(days = 30) {
  return apiFetch<{ cells: HeatmapCell[] }>(`/api/analytics/traffic-heatmap?days=${days}`);
}

export interface DeviceStat {
  device: string;
  sessions: number;
}

export function getDeviceBreakdown(days = 30, dateFrom?: Date, dateTo?: Date) {
  return apiFetch<{ devices: DeviceStat[] }>(`/api/analytics/devices${windowParams({ days, dateFrom, dateTo })}`);
}

export interface BrowserStat {
  browser: string;
  sessions: number;
}

export function getBrowserBreakdown(days = 30, dateFrom?: Date, dateTo?: Date) {
  return apiFetch<{ browsers: BrowserStat[] }>(`/api/analytics/browsers${windowParams({ days, dateFrom, dateTo })}`);
}

export interface SlowMovingProduct {
  id: string;
  name: string;
  slug: string;
  unitsSold: number;
  totalStock: number;
}

export function getSlowMovingProducts(days = 30, limit = 10) {
  return apiFetch<{ products: SlowMovingProduct[] }>(`/api/analytics/slow-moving-products?days=${days}&limit=${limit}`);
}

export interface BestSellingPrediction {
  name: string;
  recentUnits: number;
  priorUnits: number;
  growthPct: number;
}

export function getBestSellingPrediction(limit = 10) {
  return apiFetch<{ products: BestSellingPrediction[] }>(`/api/analytics/best-selling-prediction?limit=${limit}`);
}

export interface DemandForecastVariant {
  variantId: string;
  productName: string;
  sku: string;
  stock: number;
  dailyVelocity: number;
  projected7d: number;
  daysUntilStockout: number;
}

export function getDemandForecast(days = 14, limit = 10) {
  return apiFetch<{ variants: DemandForecastVariant[] }>(`/api/analytics/demand-forecast?days=${days}&limit=${limit}`);
}

/** Builds a query string from {days, limit} where `days === undefined` means "all time" — omitted
 * from the string entirely rather than sent as a value, since analyticsQuerySchema on the API side
 * treats an absent `days` the same way (see analytics.service.ts's daysAgoOrUndefined). */
function windowParams(params: Record<string, number | Date | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    search.set(key, value instanceof Date ? value.toISOString() : String(value));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

export interface OsStat {
  os: string;
  sessions: number;
}

export function getOsBreakdown(days?: number, dateFrom?: Date, dateTo?: Date) {
  return apiFetch<{ os: OsStat[] }>(`/api/analytics/os${windowParams({ days, dateFrom, dateTo })}`);
}

export interface LanguageStat {
  language: string;
  sessions: number;
}

export function getLanguageBreakdown(days?: number, limit = 10, dateFrom?: Date, dateTo?: Date) {
  return apiFetch<{ languages: LanguageStat[] }>(`/api/analytics/languages${windowParams({ days, limit, dateFrom, dateTo })}`);
}

export interface GeoBreakdown {
  countries: Array<{ countryCode: string; sessions: number }>;
  regions: Array<{ region: string; sessions: number }>;
  cities: Array<{ city: string; sessions: number }>;
}

export function getGeoBreakdown(days?: number, limit = 10, dateFrom?: Date, dateTo?: Date) {
  return apiFetch<GeoBreakdown>(`/api/analytics/geo${windowParams({ days, limit, dateFrom, dateTo })}`);
}

export interface LoggedInVsGuest {
  loggedIn: number;
  guest: number;
}

export function getLoggedInVsGuest(days?: number, dateFrom?: Date, dateTo?: Date) {
  return apiFetch<LoggedInVsGuest>(`/api/analytics/logged-in-vs-guest${windowParams({ days, dateFrom, dateTo })}`);
}

export interface EntryExitPages {
  entryPages: Array<{ path: string; sessions: number }>;
  exitPages: Array<{ path: string; sessions: number }>;
}

export function getEntryExitPages(days?: number, limit = 10, dateFrom?: Date, dateTo?: Date) {
  return apiFetch<EntryExitPages>(`/api/analytics/entry-exit-pages${windowParams({ days, limit, dateFrom, dateTo })}`);
}

export interface EngagementSummary {
  avgTimePerPageMs: number;
  avgScrollDepthPct: number;
  avgClicksPerPage: number;
  avgSessionDurationMs: number;
  avgPagesPerSession: number;
}

export function getEngagementSummary(days?: number, dateFrom?: Date, dateTo?: Date) {
  return apiFetch<EngagementSummary>(`/api/analytics/engagement${windowParams({ days, dateFrom, dateTo })}`);
}

export interface ReturningVisitorBucket {
  bucket: string;
  visitors: number;
}

export function getReturningVisitorFrequency() {
  return apiFetch<{ buckets: ReturningVisitorBucket[] }>("/api/analytics/returning-visitor-frequency");
}

export interface RecentSession {
  sessionId: string;
  visitorId: string | null;
  entryPath: string;
  exitPath: string;
  pageCount: number;
  totalDurationMs: number;
  device: string;
  startedAt: string;
}

export function getRecentSessions(limit = 20) {
  return apiFetch<{ sessions: RecentSession[] }>(`/api/analytics/recent-sessions?limit=${limit}`);
}

export interface JourneyFunnelStep {
  key: string;
  label: string;
  sessions: number;
  pctOfPrevious: number | null;
  pctOfLanding: number;
}

export interface VisitorJourneyFunnel {
  steps: JourneyFunnelStep[];
  bottleneckKey: string | null;
  repeatPurchase: { customers: number; totalCustomers: number; ratePct: number };
}

export function getJourneyFunnel(days?: number) {
  return apiFetch<VisitorJourneyFunnel>(`/api/analytics/journey-funnel${windowParams({ days })}`);
}

export interface SearchTrend {
  query: string;
  recentCount: number;
  priorCount: number;
  growthPct: number;
}

export function getSearchTrends(limit = 10) {
  return apiFetch<{ queries: SearchTrend[] }>(`/api/analytics/search-trends?limit=${limit}`);
}

export interface NoResultSearch {
  query: string;
  count: number;
  lastSearchedAt: string;
  suggestion: string | null;
}

export function getNoResultSearches(days?: number, limit = 20) {
  return apiFetch<{ queries: NoResultSearch[] }>(`/api/analytics/no-result-searches${windowParams({ days, limit })}`);
}

export interface SearchConversion {
  searchSessions: number;
  purchasedSessions: number;
  exitedSessions: number;
  purchaseRatePct: number;
  exitRatePct: number;
}

export function getSearchConversion(days?: number) {
  return apiFetch<SearchConversion>(`/api/analytics/search-conversion${windowParams({ days })}`);
}

export interface SearchAudience {
  devices: Array<{ device: string; sessions: number }>;
  loggedIn: number;
  guest: number;
}

export function getSearchAudience(days?: number) {
  return apiFetch<SearchAudience>(`/api/analytics/search-audience${windowParams({ days })}`);
}

export function getSearchesByCity(days?: number, limit = 10) {
  return apiFetch<{ cities: Array<{ city: string; sessions: number }> }>(`/api/analytics/searches-by-city${windowParams({ days, limit })}`);
}

export interface RankedProduct {
  id: string;
  name: string;
  slug: string;
  count: number;
}

export function getMostAddedToCart(days?: number, limit = 10) {
  return apiFetch<{ products: RankedProduct[] }>(`/api/analytics/most-added-to-cart${windowParams({ days, limit })}`);
}

export function getMostRemovedFromCart(days?: number, limit = 10) {
  return apiFetch<{ products: RankedProduct[] }>(`/api/analytics/most-removed-from-cart${windowParams({ days, limit })}`);
}

export function getMostWishlisted(limit = 10) {
  return apiFetch<{ products: RankedProduct[] }>(`/api/analytics/most-wishlisted?limit=${limit}`);
}

export interface ProductConversion {
  id: string;
  name: string;
  slug: string;
  views: number;
  orders: number;
  conversionRatePct: number;
}

export function getProductConversionRates(days?: number) {
  return apiFetch<{ products: ProductConversion[] }>(`/api/analytics/product-conversion${windowParams({ days })}`);
}

export interface ProductProfit {
  id: string;
  name: string;
  slug: string;
  revenue: number;
  cogs: number;
  profit: number;
}

export function getHighestProfitProducts(days?: number, limit = 10) {
  return apiFetch<{ products: ProductProfit[] }>(`/api/analytics/highest-profit-products${windowParams({ days, limit })}`);
}

export interface ProductRisk {
  id: string;
  name: string;
  slug: string;
  returnRatePct: number;
  refundRatePct: number;
  totalOrders: number;
}

export function getProductRiskMetrics(days?: number, limit = 10) {
  return apiFetch<{ products: ProductRisk[] }>(`/api/analytics/product-risk${windowParams({ days, limit })}`);
}

export interface FbtPair {
  productA: string;
  productB: string;
  coCount: number;
}

export function getFrequentlyBoughtTogetherPairs(days?: number, limit = 10) {
  return apiFetch<{ pairs: FbtPair[] }>(`/api/analytics/fbt-pairs${windowParams({ days, limit })}`);
}

export interface ProductSalesHeatmap {
  products: Array<{ id: string; name: string; totalQty: number }>;
  days: string[];
  cells: Record<string, Record<string, number>>;
}

export function getProductSalesHeatmap(days = 14, limit = 10) {
  return apiFetch<ProductSalesHeatmap>(`/api/analytics/product-sales-heatmap?days=${days}&limit=${limit}`);
}

export interface VariantPerformance {
  sku: string;
  productName: string;
  size: string;
  color: string;
  unitsSold: number;
  revenue: number;
}

export function getVariantPerformance(days?: number, limit = 10) {
  return apiFetch<{ variants: VariantPerformance[] }>(`/api/analytics/variant-performance${windowParams({ days, limit })}`);
}

export interface SizeColorPerformance {
  sizes: Array<{ value: string; unitsSold: number; revenue: number }>;
  colors: Array<{ value: string; unitsSold: number; revenue: number }>;
}

export function getSizeColorPerformance(days?: number) {
  return apiFetch<SizeColorPerformance>(`/api/analytics/size-color-performance${windowParams({ days })}`);
}

export interface InventoryTurnoverProduct {
  id: string;
  name: string;
  slug: string;
  cogsSold: number;
  inventoryValue: number;
  turnoverRatio: number;
}

export function getInventoryTurnover(days?: number, limit = 10) {
  return apiFetch<{ products: InventoryTurnoverProduct[] }>(`/api/analytics/inventory-turnover${windowParams({ days, limit })}`);
}

export interface CustomerRfmRow {
  id: string;
  name: string;
  recencyDays: number | null;
  frequency: number;
  monetary: number;
  tags: string[];
}

export function getCustomerRfmTable(limit = 50) {
  return apiFetch<{ customers: CustomerRfmRow[] }>(`/api/analytics/customer-rfm?limit=${limit}`);
}

export interface PurchaseFrequencyBucket {
  bucket: string;
  customers: number;
}

export function getPurchaseFrequencyDistribution() {
  return apiFetch<{ buckets: PurchaseFrequencyBucket[] }>("/api/analytics/purchase-frequency");
}

export interface PaymentMethodStat {
  method: string;
  orders: number;
  revenue: number;
}

export function getFavoritePaymentMethod(days?: number, dateFrom?: Date, dateTo?: Date) {
  return apiFetch<{ methods: PaymentMethodStat[] }>(`/api/analytics/favorite-payment-method${windowParams({ days, dateFrom, dateTo })}`);
}

export interface PurchaseTimeDistribution {
  byHour: Array<{ hour: number; orders: number }>;
  byDayOfWeek: Array<{ dow: number; orders: number }>;
}

export function getPurchaseTimeDistribution(days?: number) {
  return apiFetch<PurchaseTimeDistribution>(`/api/analytics/purchase-time${windowParams({ days })}`);
}

export interface CustomerLocationBreakdown {
  divisions: Array<{ division: string; orders: number; revenue: number }>;
  districts: Array<{ district: string; orders: number; revenue: number }>;
}

export function getCustomerLocationBreakdown(days?: number, limit = 10) {
  return apiFetch<CustomerLocationBreakdown>(`/api/analytics/customer-location${windowParams({ days, limit })}`);
}

// Section 7 — Marketing Intelligence

export interface CouponEffectiveness {
  code: string;
  type: string;
  orders: number;
  discountGiven: number;
  revenue: number;
}

export function getCouponEffectiveness(days?: number, limit = 10) {
  return apiFetch<{ coupons: CouponEffectiveness[] }>(`/api/analytics/coupon-effectiveness${windowParams({ days, limit })}`);
}

export interface BundlePerformance {
  name: string;
  orders: number;
  discountGiven: number;
  revenue: number;
}

export function getBundlePerformance(days?: number, limit = 10) {
  return apiFetch<{ bundles: BundlePerformance[] }>(`/api/analytics/bundle-performance${windowParams({ days, limit })}`);
}

export interface FlashSalePerformance {
  id: string;
  name: string;
  startsAt: string;
  endsAt: string;
  unitsSold: number;
  revenue: number;
}

export function getFlashSalePerformance(limit = 10) {
  return apiFetch<{ sales: FlashSalePerformance[] }>(`/api/analytics/flash-sale-performance${windowParams({ limit })}`);
}

export interface CampaignDeliveryStat {
  id: string;
  name: string;
  channel: string;
  sent: number;
  failed: number;
  pending: number;
  total: number;
}

export function getCampaignDeliveryStats(limit = 10) {
  return apiFetch<{ campaigns: CampaignDeliveryStat[] }>(`/api/analytics/campaign-delivery${windowParams({ limit })}`);
}

export interface LoyaltyPointsOverview {
  issued: number;
  redeemed: number;
  outstanding: number;
  customersWithBalance: number;
}

export function getLoyaltyPointsOverview() {
  return apiFetch<LoyaltyPointsOverview>("/api/analytics/loyalty-points");
}

// Section 8 — Sales Intelligence

export interface DiscountUsageBreakdown {
  totalOrders: number;
  ordersWithDiscount: number;
  discountedOrderRatePct: number;
  couponDiscountTotal: number;
  bundleDiscountTotal: number;
  subtotalTotal: number;
  discountRatePct: number;
}

export function getDiscountUsageBreakdown(days?: number, dateFrom?: Date, dateTo?: Date) {
  return apiFetch<DiscountUsageBreakdown>(`/api/analytics/discount-usage${windowParams({ days, dateFrom, dateTo })}`);
}

export interface ReturnRequestAnalytics {
  byTypeStatus: Array<{ type: string; status: string; count: number }>;
  topReasons: Array<{ reason: string; count: number }>;
}

export function getReturnRequestAnalytics(days?: number, dateFrom?: Date, dateTo?: Date) {
  return apiFetch<ReturnRequestAnalytics>(`/api/analytics/return-request-analytics${windowParams({ days, dateFrom, dateTo })}`);
}

export interface CourierPerformance {
  byStatus: Array<{ status: string; count: number }>;
  lossByReason: Array<{ reason: string; count: number; amount: number }>;
  totalLoss: number;
}

export function getCourierPerformance(days?: number, dateFrom?: Date, dateTo?: Date) {
  return apiFetch<CourierPerformance>(`/api/analytics/courier-performance${windowParams({ days, dateFrom, dateTo })}`);
}

// Section 9 — Financial Analytics

export interface ProfitTrendPoint {
  date: string;
  revenue: number;
  cogs: number;
  profit: number;
}

export function getProfitTrend(days = 30) {
  // costCoverage: order lines in the window with / without a recorded cost (Phase 6) — margin covers the recorded ones.
  return apiFetch<{ series: ProfitTrendPoint[]; costCoverage: { recorded: number; missing: number } }>(`/api/analytics/profit-trend${windowParams({ days })}`);
}

export interface FinancialCostBreakdown {
  refundCost: number;
  discountCost: number;
  courierLossCost: number;
  courierLossCount: number;
}

export function getFinancialCostBreakdown(days?: number) {
  return apiFetch<FinancialCostBreakdown>(`/api/analytics/financial-costs${windowParams({ days })}`);
}

/** VAT from each order's own tax snapshot (registry `tax_collected`) — never the current rate applied to history. */
export interface EstimatedTax {
  taxEnabled: boolean;
  defaultTaxRatePct: number;
  /** Σ tax snapshot of realised orders in the window. */
  estimatedTax: number;
  /** Net sales in the window. */
  revenue: number;
  taxRecordedOrders?: number;
  /** Realised orders placed before tax was snapshotted (counted, not estimated). */
  taxUnrecordedOrders?: number;
}

export function getEstimatedTax(days?: number) {
  return apiFetch<EstimatedTax>(`/api/analytics/estimated-tax${windowParams({ days })}`);
}

// Section 10 — Inventory Intelligence

export interface DeadStockVariant {
  productId: string;
  name: string;
  variantId: string;
  sku: string;
  size: string;
  color: string;
  stock: number;
  /** null = cost missing (blueprint P-1), never 0. */
  tiedUpValue: number | null;
  costBasis: "BOOK" | "PROVISIONAL" | "ESTIMATED" | "CATALOG" | "MISSING";
}

export function getDeadStock(days = 90, limit = 10) {
  return apiFetch<{ variants: DeadStockVariant[] }>(`/api/analytics/dead-stock${windowParams({ days, limit })}`);
}

export interface StockMovementSummary {
  reason: string;
  movements: number;
  units: number;
}

export function getStockMovementSummary(days?: number) {
  return apiFetch<{ reasons: StockMovementSummary[] }>(`/api/analytics/stock-movement-summary${windowParams({ days })}`);
}

// Section 11 — Operational Analytics

export interface FulfillmentTime {
  avgHoursToShip: number | null;
  avgHoursShipToDeliver: number | null;
  avgHoursToDeliver: number | null;
  deliveredOrders: number;
}

export function getFulfillmentTime(days?: number) {
  return apiFetch<FulfillmentTime>(`/api/analytics/fulfillment-time${windowParams({ days })}`);
}

export interface AdminActivitySummary {
  byAdmin: Array<{ id: string; name: string; actions: number }>;
  byAction: Array<{ action: string; count: number }>;
}

export function getAdminActivitySummary(days?: number, limit = 10) {
  return apiFetch<AdminActivitySummary>(`/api/analytics/admin-activity${windowParams({ days, limit })}`);
}

// Section 12 — User Behavior

export interface WishlistConversion {
  totalWishlisted: number;
  converted: number;
  conversionRatePct: number;
}

export function getWishlistConversion(days?: number) {
  return apiFetch<WishlistConversion>(`/api/analytics/wishlist-conversion${windowParams({ days })}`);
}

export interface ReviewBehaviorStats {
  byRating: Array<{ rating: number; count: number }>;
  byStatus: Array<{ status: string; count: number; verified: number }>;
  avgRating: number;
}

export function getReviewBehaviorStats(days?: number) {
  return apiFetch<ReviewBehaviorStats>(`/api/analytics/review-behavior${windowParams({ days })}`);
}

export interface FeedbackVolume {
  total: number;
  read: number;
  unread: number;
}

export function getFeedbackVolume(days?: number) {
  return apiFetch<FeedbackVolume>(`/api/analytics/feedback-volume${windowParams({ days })}`);
}

// Section 14 — Lifetime Data

export interface LifetimeYearlyTrendPoint {
  year: number;
  orders: number;
  revenue: number;
}

export function getLifetimeYearlyTrend() {
  return apiFetch<{ years: LifetimeYearlyTrendPoint[] }>("/api/analytics/lifetime-yearly-trend");
}

// Section 15 — Reports (CSV export URLs — plain GET, admin session cookie carries auth, same
// pattern the Orders export used before it moved to apiDownload)

export function downloadCustomerRfmCsvUrl() {
  return `${publicApiUrl()}/api/analytics/export/customer-rfm.csv`;
}

export function downloadRevenueCsvUrl(days = 365) {
  return `${publicApiUrl()}/api/analytics/export/revenue.csv?days=${days}`;
}

export function downloadInventoryTurnoverCsvUrl() {
  return `${publicApiUrl()}/api/analytics/export/inventory-turnover.csv`;
}

// ─── Daily pulse (docs/METRICS_REGISTRY.md §4.5) ─────────────────────────────────────────────────────────────────────

export const OPS_COUNT_KEYS = [
  "placed",
  "placed_web",
  "placed_landing",
  "placed_phone",
  "confirmed",
  "cancelled",
  "booked",
  "booked_cod_value",
  "shipped",
  "delivered",
  "partially_delivered",
  "returned",
] as const;
export type OpsCountKey = (typeof OPS_COUNT_KEYS)[number];
export type OpsCounts = Record<OpsCountKey, number>;

export interface OpsQueues {
  awaitingConfirmation: number;
  onHold: number;
  holdsDue: number;
  readyToBook: number;
  withCourier: number;
  withCourierCod: number;
  stuckWithCourier: number;
  partialToReconcile: number;
  /** Refused parcels reported coming back longer ago than the store's follow-up days, not scanned in yet. */
  returnsNotBack: number;
  returnNotBackDays: number;
}

export interface OpsStaffRow {
  adminId: string;
  name: string;
  confirmed: number;
  cancelled: number;
  packed: number;
  shipped: number;
  other: number;
  total: number;
}

export interface OpsPulse {
  date: string;
  timezone: string;
  currency: string;
  partialDay: boolean;
  asOf: string | null;
  day: OpsCounts;
  yesterday: OpsCounts;
  lastWeek: OpsCounts;
  typical: OpsCounts;
  comparisonDates: { yesterday: string; lastWeek: string; typical: string[] };
  hourly: Array<{ hour: number; day: number; typical: number }>;
  cohort: { placed: number; waiting: number; onHold: number; confirmed: number; withCourier: number; delivered: number; returned: number; cancelled: number };
  staff: OpsStaffRow[];
  queues: OpsQueues;
}

export interface OpsDailyRow extends OpsCounts {
  date: string;
  realised_net_sales: number;
  orders_realised: number;
  payments_received: number;
}

/** One business day's operations against yesterday, the same weekday last week and the usual for that weekday. */
export function getOpsPulse(date?: string) {
  return apiFetch<OpsPulse>(`/api/analytics/ops-pulse${date ? `?date=${date}` : ""}`);
}

/** A row per business day in [from, to] (inclusive, YYYY-MM-DD). */
export function getOpsDaily(from: string, to: string) {
  return apiFetch<{ timezone: string; currency: string; days: OpsDailyRow[]; totals: OpsDailyRow }>(`/api/analytics/ops-daily?from=${from}&to=${to}`);
}

// ─── Traffic channels (docs/METRICS_REGISTRY.md §4.6) ────────────────────────────────────────────────────────────────

export interface ChannelPerformanceRow {
  key: string;
  label: string;
  channel: string | null;
  paid: boolean;
  sessions: number;
  orders: number;
  conversionRate: number | null;
  netSales: number;
  realisedOrders: number;
  aov: number;
}

export interface ChannelPerformance {
  channels: ChannelPerformanceRow[];
  totals: { sessions: number; orders: number; netSales: number; reattributedFromDirect: number };
  lookbackDays: number;
}

/** Visits, orders, conversion and realised net sales per traffic channel (orders: last non-direct click). */
export function getChannelPerformance(dateFrom: Date, dateTo: Date) {
  return apiFetch<ChannelPerformance>(`/api/analytics/channel-performance${windowParams({ dateFrom, dateTo })}`);
}

// ─── Delivery outcomes (docs/METRICS_REGISTRY.md §4.7) ───────────────────────────────────────────────────────────────

export interface OutcomeCounts {
  parcels: number;
  delivered: number;
  partial: number;
  refused: number;
  successRate: number;
  refusalRate: number;
}

export interface OutcomeTotals extends OutcomeCounts {
  refusedCodValue: number;
  avgDaysToDeliver: number | null;
}

export interface OutcomeRow extends OutcomeCounts {
  key: string;
  avgDaysToDeliver: number | null;
}

export interface RepeatRefuser {
  phone: string;
  name: string;
  refused: number;
  delivered: number;
  partial: number;
  refusedCodValue: number;
  lastOrderId: string;
}

export interface DeliveryOutcomes {
  range: { from: string; to: string };
  currency: string;
  totals: OutcomeTotals;
  previous: OutcomeTotals | null;
  byDistrict: OutcomeRow[];
  byDivision: OutcomeRow[];
  byProduct: Array<OutcomeRow & { productId: string }>;
  byPayment: OutcomeRow[];
  byValue: OutcomeRow[];
  byCustomer: OutcomeRow[];
  byChannel: OutcomeRow[];
  weekly: Array<{ week: string; parcels: number; delivered: number; partial: number; refused: number; successRate: number }>;
  repeatRefusers: RepeatRefuser[];
  minParcels: number;
}

/** Parcels that finished with the courier in the period: delivered, part delivered or refused — and where refusals cluster. */
export function getDeliveryOutcomes(dateFrom: Date, dateTo: Date) {
  return apiFetch<DeliveryOutcomes>(`/api/analytics/delivery-outcomes${windowParams({ dateFrom, dateTo })}`);
}

// ─── Order COD risk (docs/METRICS_REGISTRY.md §4.8) ──────────────────────────────────────────────────────────────────

export interface OrderRisk {
  level: "low" | "medium" | "high";
  reasons: string[];
  trusted: boolean;
  history: { delivered: number; partial: number; refused: number; cancelledBeforeBooking: number; open: number; refusedCodValue: number };
}

/** The phone's earlier orders at this store, as a risk level with reasons — up to 100 orders per call. */
export function getOrderRisk(orderIds: string[]) {
  return apiFetch<{ orders: Record<string, OrderRisk> }>(`/api/analytics/order-risk?orders=${orderIds.map(encodeURIComponent).join(",")}`);
}

// ─── Courier check report (2026-12-08) ─────────────────────────────────────────────────────────────────────────────────

export interface CourierTrustReport {
  waiting: {
    scanned: number;
    risky: number;
    watch: number;
    unchecked: number;
    orders: {
      id: string;
      orderNumber: string;
      customerName: string;
      customerPhone: string;
      total: number;
      createdAt: string;
      level: CourierTrustLevel;
      pct: number | null;
      reasons: string[];
    }[];
  };
  accuracy: { days: number; since: string; rows: { level: CourierTrustLevel; parcels: number; delivered: number; refused: number }[] };
}

/** Orders not yet booked whose courier record is Risky or Watch, and how earlier verdicts turned out. Stored data only. */
export function getCourierTrustReport() {
  return apiFetch<CourierTrustReport>("/api/analytics/courier-trust");
}

// ─── Anomalies and the daily brief (docs/METRICS_REGISTRY.md §4.9) ───────────────────────────────────────────────────

export interface Anomaly {
  key: string;
  label: string;
  direction: "up" | "down";
  value: number;
  expected: number;
  changePct: number | null;
  score: number;
}

export interface AnomalyReport {
  date: string;
  partialDay: boolean;
  asOf: string | null;
  anomalies: Anomaly[];
}

export interface DailyBrief {
  date: string;
  partialDay: boolean;
  headline: string;
  lines: string[];
  unusual: string[];
  todo: string[];
  watch: string[];
}

/** What's unusual about a business day (default today, compared by this time). */
export function getAnomalies(date?: string) {
  return apiFetch<AnomalyReport>(`/api/analytics/anomalies${date ? `?date=${date}` : ""}`);
}

/** A business day in a few plain sentences (default yesterday). */
export function getDailyBrief(date?: string) {
  return apiFetch<DailyBrief>(`/api/analytics/daily-brief${date ? `?date=${date}` : ""}`);
}

// ─── Product action list (docs/METRICS_REGISTRY.md §4.10) ────────────────────────────────────────────────────────────

export type ProductActionKind = "sold_out" | "restock" | "refusals" | "fix_page" | "clear_stock" | "promote";

export interface ProductAction {
  productId: string;
  name: string;
  slug: string;
  kind: ProductActionKind;
  priority: 1 | 2 | 3;
  title: string;
  detail: string;
  sortKey: number;
}

export interface ProductActionsReport {
  actions: ProductAction[];
  baseline: { viewToCartRate: number; viewToOrderRate: number; refusalRate: number; currency: string };
  counts: Record<ProductActionKind, number>;
}

/** What to do per product — restock, sold out, refusals, fix the page, clear stock, promote — most urgent first. */
export function getProductActions() {
  return apiFetch<ProductActionsReport>("/api/analytics/product-actions");
}

// ─── Why did it change (docs/METRICS_REGISTRY.md §4.11) ──────────────────────────────────────────────────────────────

export interface Decomposition<K extends string> {
  before: number;
  after: number;
  total: number;
  effects: Record<K, number>;
}

export interface Mover {
  key: string;
  before: number;
  after: number;
  change: number;
}

export interface WhyChanged {
  range: { from: string; to: string };
  previous: { from: string; to: string };
  webOrders: Decomposition<"visits" | "conversion">;
  otherOrders: { before: number; after: number };
  netSales: Decomposition<"orders" | "orderValue">;
  numbers: Record<"before" | "after", { sessions: number; webOrders: number; orders: number; realisedOrders: number; netSales: number }>;
  movers: Record<"products" | "districts" | "channels", { up: Mover[]; down: Mover[] }>;
}

/** The report period against the one before: website orders = visits × conversion, net sales = orders × order value,
 * split exactly, plus the biggest movers by product, district and channel. */
export function getWhyChanged(dateFrom: Date, dateTo: Date) {
  return apiFetch<WhyChanged>(`/api/analytics/why-changed${windowParams({ dateFrom, dateTo })}`);
}

// ─── Ad returns (docs/METRICS_REGISTRY.md §4.12) ─────────────────────────────────────────────────────────────────────

export interface AdReturnRow {
  key: string;
  name: string;
  financeCampaignId: string | null;
  sessions: number;
  orders: number;
  realisedOrders: number;
  netSales: number;
  grossMargin: number;
  spend: number | null;
  plannedShare: number | null;
  roas: number | null;
  profitAfterAds: number | null;
  costPerRealisedOrder: number | null;
}

export interface AdReturnsReport {
  range: { from: string; to: string };
  campaigns: AdReturnRow[];
  totals: { spend: number; netSales: number; grossMargin: number; orders: number; realisedOrders: number; profitAfterAds: number | null; roas: number | null };
  unmatchedSpend: Array<{ name: string; spend: number }>;
  financeConnected: boolean;
}

/** What each ad campaign really returned: delivered net sales, margin, and — with Finance spend — ROAS and profit. */
export function getAdReturns(dateFrom: Date, dateTo: Date) {
  return apiFetch<AdReturnsReport>(`/api/analytics/ad-returns${windowParams({ dateFrom, dateTo })}`);
}

// ─── Ad signals: what the store reports to its ad platforms about real outcomes ───────────────────────────────────────

export type SignalPlatform = "META" | "TIKTOK" | "GOOGLE";

export interface AdSignalsReport {
  range: { from: string; to: string };
  platforms: Array<{ platform: SignalPlatform; connected: boolean; mode: "live" | "test" | "validate" | "off"; apiVersion: string; sent: number; test: number; skipped: number; failed: number; valueSent: number }>;
  coverage: { websiteOrders: number; consent: number; metaClick: number; metaBrowser: number; tiktokClick: number; googleClick: number };
  /** Chat orders reported to Meta as a Purchase when confirmed. */
  chatPurchases: { messenger: boolean; whatsapp: boolean; sent: number; skipped: number; failed: number; valueSent: number; adChats: number };
  recentIssues: Array<{ orderId: string; orderNumber: string; platform: SignalPlatform; kind: "DELIVERED" | "PURCHASE"; status: "SKIPPED" | "FAILED"; reason: string; at: string }>;
}

/** Delivered-purchase reports per platform, match coverage of website orders, and the latest skipped or failed reports. */
export function getAdSignals(dateFrom: Date, dateTo: Date) {
  return apiFetch<AdSignalsReport>(`/api/analytics/ad-signals${windowParams({ dateFrom, dateTo })}`);
}

// ─── Cancellations before sending (order-outcomes programme PR 2) ────────────────────────────────────────────────────

export interface CancelBreakdownRow {
  key: string;
  label: string;
  orders: number;
  cancelled: number;
  rate: number;
}

export interface Cancellations {
  range: { from: string; to: string };
  totals: { orders: number; cancelledBeforeSending: number; cancelRate: number; refusedAfterSending: number };
  reasons: Array<{ reason: string; label: string; count: number; share: number; /** The store's own reasons inside it. */ own?: Array<{ label: string; count: number }> }>;
  byChannel: CancelBreakdownRow[];
  byLanding: CancelBreakdownRow[];
  byProduct: CancelBreakdownRow[];
  minOrders: number;
}

export function getCancellations(dateFrom: Date, dateTo: Date) {
  return apiFetch<Cancellations>(`/api/analytics/cancellations${windowParams({ dateFrom, dateTo })}`);
}

/** Team activity (owner only): who moved which orders in the period, and how fast each admin confirms. */
export interface TeamMember {
  adminId: string;
  name: string;
  confirmed: number;
  cancelled: number;
  packed: number;
  shipped: number;
  delivered: number;
  returned: number;
  total: number;
  medianMinutesToConfirm: number | null;
  /** Orders they confirmed with a price cut, and the taka taken off in all. */
  discountedOrders?: number;
  discountGiven?: number;
}
export interface TeamActivity {
  range: { from: string; to: string };
  people: TeamMember[];
  automatic: Omit<TeamMember, "adminId" | "name" | "medianMinutesToConfirm" | "discountedOrders" | "discountGiven">;
}
export function getTeamActivity(days?: number) {
  return apiFetch<TeamActivity>(`/api/analytics/team${windowParams({ days })}`);
}
