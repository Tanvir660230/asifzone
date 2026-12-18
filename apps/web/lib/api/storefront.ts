import { cardProduct, cardProducts } from "@/lib/card-product";
import type {
  Banner,
  BundleForProduct,
  Category,
  CategoryStockOverview,
  FeaturedReview,
  FlashSale,
  HomepageSection,
  PaymentMethodOption,
  PublicLandingPage,
  PublicProductFamily,
  Product,
  SearchSuggestions,
  SocialLink,
  StorefrontProductQuery,
  StorefrontProductResult,
  StoreSettings,
  UrgencySignals,
} from "@clothing-brand/shared";
import { apiBaseUrl, cacheTag } from "../runtime-config";

const REVALIDATE_SECONDS = 60;

/** `revalidate: false` opts out of Next's fetch cache entirely (`cache: "no-store"`) — for the
 * handful of endpoints that already sit behind their own short-lived Redis cache on the API side,
 * so this second layer only adds staleness (up to `revalidate` seconds) without buying anything;
 * the homepage route is already `force-dynamic`, so this doesn't change when the page itself
 * renders, just removes a redundant cache in front of the real one.
 *
 * `tags` lets a product mutation bust this specific cache entry on demand (see app/api/revalidate/
 * route.ts and the API's product.cache.ts) instead of waiting out `revalidate` seconds — `revalidate`
 * stays in place regardless, as the fallback for whenever the on-demand call doesn't fire (the secret
 * isn't configured yet, the request fails, ...). */
async function storefrontFetch<T>(path: string, revalidate: number | false = REVALIDATE_SECONDS, tags?: string[]): Promise<T> {
  const res = await fetch(
    `${apiBaseUrl()}${path}`,
    // Tags are namespaced by installation (Phase 1C) — the API and /api/revalidate speak the plain names.
    revalidate === false ? { cache: "no-store" } : { next: { revalidate, tags: typeof window === "undefined" ? tags?.map(cacheTag) : undefined } },
  );
  if (!res.ok) throw new Error(`Storefront fetch failed (${res.status}): ${path}`);
  return res.json();
}

/** Used by layouts that wrap every route and can never be force-dynamic themselves — falls back to
 * `fallback` on any fetch failure (including the Docker image build, when the api container isn't
 * reachable yet) instead of failing the whole page render. */
async function safe<T>(fetcher: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fetcher();
  } catch (err) {
    // Silent otherwise — a real runtime failure (API blip, timeout) would render generic fallback
    // branding/nav with no trace anywhere that it happened, indistinguishable from the expected
    // "API container isn't up yet during Docker build" case this fallback exists for.
    console.error(`[storefront] ${fetcher.name || "fetch"} failed, using fallback:`, err);
    return fallback;
  }
}

export interface CategoryTreeNode extends Category {
  children: CategoryTreeNode[];
}

export function getCategoryTree() {
  return storefrontFetch<{ tree: CategoryTreeNode[] }>("/api/categories/tree");
}

export function getCategoryTreeSafe() {
  return safe(getCategoryTree, { tree: [] });
}

export function getCategoryBySlug(slug: string) {
  return storefrontFetch<{ category: Category; breadcrumb: Category[] }>(
    `/api/categories/slug/${encodeURIComponent(slug)}`,
  );
}

/** Live stock counts for a category page: the category's own rollup plus a per-subcategory
 * breakdown. Short revalidate window (same as facets) since stock moves with every order. */
export function getCategoryStockOverview(slug: string) {
  return storefrontFetch<CategoryStockOverview>(`/api/categories/slug/${encodeURIComponent(slug)}/stock`, 60);
}

export function getProductBySlug(slug: string) {
  return storefrontFetch<{ product: Product }>(`/api/products/slug/${encodeURIComponent(slug)}`, REVALIDATE_SECONDS, [`product:${slug}`]);
}

/** The product families a product page shows (docs/VARIANT_GROUPS_AND_LANDING_PAGES.md §3). A family edit shows within a
 * minute; a failed read shows no families rather than failing the product page. */
export async function getProductFamilies(productId: string): Promise<PublicProductFamily[]> {
  try {
    const { families } = await storefrontFetch<{ families: PublicProductFamily[] }>(`/api/product-families/for/${encodeURIComponent(productId)}`, REVALIDATE_SECONDS);
    return families;
  } catch {
    return [];
  }
}

/** Where an unknown product slug now lives, if a redirect covers it (a published product was renamed).
 * The middleware already redirects, but it re-reads the list only every few minutes; this lookup is
 * tagged `product:<slug>` — the tag the API busts for the old slug on a rename — so the old URL
 * redirects as soon as the rename lands. The query string only gives each slug its own cache entry. */
export async function findProductRedirect(slug: string): Promise<string | null> {
  const fromPath = `/product/${slug}`;
  const { redirects } = await storefrontFetch<{ redirects: { fromPath: string; toPath: string }[] }>(
    `/api/redirects/active?for=${encodeURIComponent(slug)}`,
    REVALIDATE_SECONDS,
    [`product:${slug}`],
  );
  return redirects.find((r) => r.fromPath === fromPath)?.toPath ?? null;
}

export function listStorefrontProducts(params: Partial<StorefrontProductQuery> = {}) {
  const query = new URLSearchParams();
  if (params.category) query.set("category", params.category);
  if (params.search) query.set("search", params.search);
  if (params.featured) query.set("featured", "true");
  if (params.sort) query.set("sort", params.sort);
  if (params.page) query.set("page", String(params.page));
  if (params.pageSize) query.set("pageSize", String(params.pageSize));
  if (params.sizes?.length) query.set("sizes", params.sizes.join(","));
  if (params.colors?.length) query.set("colors", params.colors.join(","));
  if (params.minPrice !== undefined) query.set("minPrice", String(params.minPrice));
  if (params.maxPrice !== undefined) query.set("maxPrice", String(params.maxPrice));

  // Listings feed cards only: send them the card shape (lib/card-product.ts), not the full product.
  return storefrontFetch<StorefrontProductResult>(`/api/products/storefront?${query.toString()}`, REVALIDATE_SECONDS, ["products:listing"]).then(cardProducts);
}

/** Every published product in full (descriptions, all variants), for the Merchant Center feed — not the card shape the
 * listings get. Pages of 100, at most 5,000 products. */
export async function listAllStorefrontProductsFull(): Promise<Product[]> {
  const pageSize = 100;
  const products: Product[] = [];
  for (let page = 1; page <= 50; page++) {
    const result = await storefrontFetch<StorefrontProductResult>(`/api/products/storefront?page=${page}&pageSize=${pageSize}`, REVALIDATE_SECONDS, ["products:listing"]);
    products.push(...result.items);
    if (result.items.length < pageSize) break;
  }
  return products;
}

export interface StorefrontFacets {
  sizes: string[];
  colors: { color: string; colorHex: string | null }[];
  minPrice: number;
  maxPrice: number;
}

export function getStorefrontFacets(params: { category?: string; search?: string } = {}) {
  const query = new URLSearchParams();
  if (params.category) query.set("category", params.category);
  if (params.search) query.set("search", params.search);
  return storefrontFetch<StorefrontFacets>(`/api/products/storefront/facets?${query.toString()}`, 60, ["products:listing"]);
}

export function getActiveFlashSale() {
  return storefrontFetch<{ flashSale: FlashSale | null }>("/api/flash-sales/active", 30);
}

export function getActiveBanners(placement: "HERO_CAROUSEL" | "PROMO_STRIP" = "HERO_CAROUSEL") {
  return storefrontFetch<{ banners: Banner[] }>(`/api/banners/active?placement=${placement}`, false);
}

export function getActiveHomepageSections() {
  return storefrontFetch<{ sections: HomepageSection[] }>("/api/homepage-sections/active", false);
}

/** Approved, written reviews across the store — the homepage "Customer reviews" section. */
export function getFeaturedReviews(params: { count: number; minRating: number }) {
  return storefrontFetch<{ reviews: FeaturedReview[] }>(`/api/reviews/featured?count=${params.count}&minRating=${params.minRating}`, 120);
}

export function getActiveHomepageSectionsSafe() {
  return safe(getActiveHomepageSections, { sections: [] });
}

/** Tagged "settings" so a settings save revalidates it immediately (the API calls /api/revalidate — Phase 7). */
export function getSiteSettings() {
  return storefrontFetch<{ settings: StoreSettings }>("/api/settings", 300, ["settings"]);
}

/** Outage placeholder — rendered only when the API is unreachable (image build, outage); never a reader of store truth.
 * Its currency/timezone mirror the StoreSetting schema defaults, so a placeholder render can't disagree with a fresh store. */
const DEFAULT_STORE_SETTINGS: StoreSettings = {
  id: "singleton",
  storeName: "Store",
  tagline: null,
  logoUrl: null,
  logoOnDarkUrl: null,
  faviconUrl: null,
  ogImageUrl: null,
  seoTitle: null,
  seoDescription: null,
  newsletterHeading: null,
  newsletterText: null,
  currency: "BDT",
  timezone: "Asia/Dhaka",
  contactEmail: null,
  contactPhone: null,
  shippingFeeDhaka: "60",
  shippingFeeOutsideDhaka: "120",
  courierReturnFeeDhaka: "60",
  courierReturnFeeOutsideDhaka: "120",
  taxEnabled: false,
  defaultTaxRate: null,
  rewardPointsPerCurrency: "0",
  whatsappMessage: null,
  whatsappLabel: "WhatsApp",
  callEnabled: false,
  callLabel: "Call Us",
  liveChatEnabled: false,
  productionEnabled: false,
  featureOverrides: {},
  liveChatLabel: "Live Chat",
  tawkPropertyId: null,
  tawkWidgetId: null,
  paymentMethodsImageUrl: null,
  codEnabled: true,
  onlinePaymentEnabled: true,
  epsPaymentEnabled: false,
  googleSiteVerification: null,
  legalName: null,
  addressLine: null,
  addressCity: null,
  addressRegion: null,
  addressPostalCode: null,
  addressCountry: null,
  legalJurisdiction: null,
  supportHours: null,
  returnWindowDays: null,
  returnPolicyKind: "RETURN",
  returnConditions: null,
  handlingDaysMin: null,
  handlingDaysMax: null,
  updatedAt: new Date(0).toISOString(),
};

export function getSiteSettingsSafe() {
  return safe(getSiteSettings, { settings: DEFAULT_STORE_SETTINGS });
}

export function getActiveSocialLinks() {
  return storefrontFetch<{ links: SocialLink[] }>("/api/social-links/active", 300);
}

export function getActiveSocialLinksSafe() {
  return safe(getActiveSocialLinks, { links: [] });
}

export function getActivePaymentMethods() {
  return storefrontFetch<{ methods: PaymentMethodOption[] }>("/api/payment-methods/active", 300);
}

export function getActivePaymentMethodsSafe() {
  return safe(getActivePaymentMethods, { methods: [] });
}

export function getSimilarProducts(productId: string) {
  return storefrontFetch<{ items: Product[] }>(`/api/products/${encodeURIComponent(productId)}/similar`, REVALIDATE_SECONDS, [`product:${productId}`]).then(cardProducts);
}

export function getFrequentlyBoughtTogether(productId: string) {
  return storefrontFetch<{ items: Product[] }>(
    `/api/products/${encodeURIComponent(productId)}/frequently-bought-together`,
    REVALIDATE_SECONDS,
    [`product:${productId}`],
  ).then(cardProducts);
}

export function getCompleteYourLook(productId: string) {
  return storefrontFetch<{ items: Product[] }>(`/api/products/${encodeURIComponent(productId)}/complete-your-look`, REVALIDATE_SECONDS, [`product:${productId}`]).then(cardProducts);
}

export function getBudgetAlternatives(productId: string) {
  return storefrontFetch<{ items: Product[] }>(`/api/products/${encodeURIComponent(productId)}/budget-alternatives`, REVALIDATE_SECONDS, [`product:${productId}`]).then(cardProducts);
}

export function getUpgradeOptions(productId: string) {
  return storefrontFetch<{ items: Product[] }>(`/api/products/${encodeURIComponent(productId)}/upgrade-options`, REVALIDATE_SECONDS, [`product:${productId}`]).then(cardProducts);
}

export function getPremiumAlternatives(productId: string) {
  return storefrontFetch<{ items: Product[] }>(`/api/products/${encodeURIComponent(productId)}/premium-alternatives`, REVALIDATE_SECONDS, [`product:${productId}`]).then(cardProducts);
}

/** The active cross-sell bundle (if any) anchored on this product's category, plus the live
 * suggested products — powers the PDP's "Complete the Bundle" section. */
export function getBundleForProduct(productId: string) {
  return storefrontFetch<{ result: BundleForProduct | null }>(
    `/api/bundles/for-product/${encodeURIComponent(productId)}`,
    REVALIDATE_SECONDS,
    [`product:${productId}`],
  ).then(({ result }) => ({ result: result && { ...result, suggestedProducts: result.suggestedProducts.map(cardProduct) } }));
}

/** Server-side, unfiltered "Trending Now" — distinct from the client-only `fetchTrendingProducts`
 * (used on the homepage with a visitor-specific price budget from localStorage). */
export function getTrendingProducts() {
  return storefrontFetch<{ items: Product[] }>("/api/products/storefront/trending").then(cardProducts);
}

/** Real, aggregate urgency signals (views/purchases/velocity) for a single product's PDP. */
export function getUrgencySignals(productId: string) {
  return storefrontFetch<UrgencySignals>(`/api/products/${encodeURIComponent(productId)}/urgency-signals`, REVALIDATE_SECONDS, [`product:${productId}`]);
}

/** Client-side, fire-and-forget page-view beacon — not `storefrontFetch` since it's a POST
 * with no response body to cache. */
export function logProductView(productId: string): void {
  fetch(`${apiBaseUrl()}/api/products/${encodeURIComponent(productId)}/view`, { method: "POST" }).catch(() => {
    // best-effort only — a failed view log must never affect the visitor's experience
  });
}

/** Client-side fetch — hydrates a locally-stored id list (e.g. "recently viewed") into full
 * product records. Public GET, no credentials needed. */
export async function fetchProductsByIds(ids: string[]) {
  if (ids.length === 0) return { items: [] as Product[] };
  const res = await fetch(`${apiBaseUrl()}/api/products/storefront/by-ids?ids=${ids.map(encodeURIComponent).join(",")}`);
  if (!res.ok) throw new Error(`Products-by-ids fetch failed (${res.status})`);
  return res.json() as Promise<{ items: Product[] }>;
}

/** Client-side fetch (not `storefrontFetch`/ISR) — params come from the visitor's localStorage
 * signal, which the server has no access to. Public GET, no credentials needed. */
export async function fetchTrendingProducts(params: { minPrice?: number; maxPrice?: number; limit?: number } = {}) {
  const query = new URLSearchParams();
  if (params.minPrice !== undefined) query.set("minPrice", String(params.minPrice));
  if (params.maxPrice !== undefined) query.set("maxPrice", String(params.maxPrice));
  if (params.limit !== undefined) query.set("limit", String(params.limit));

  const res = await fetch(`${apiBaseUrl()}/api/products/storefront/trending?${query.toString()}`);
  if (!res.ok) throw new Error(`Trending fetch failed (${res.status})`);
  return res.json() as Promise<{ items: Product[] }>;
}

/** Client-side fetch — see fetchTrendingProducts. */
export async function fetchRecommendedProducts(params: { categoryIds: string[]; exclude?: string; limit?: number }) {
  const query = new URLSearchParams();
  query.set("categoryIds", params.categoryIds.join(","));
  if (params.exclude) query.set("exclude", params.exclude);
  if (params.limit !== undefined) query.set("limit", String(params.limit));

  const res = await fetch(`${apiBaseUrl()}/api/products/storefront/recommended?${query.toString()}`);
  if (!res.ok) throw new Error(`Recommended fetch failed (${res.status})`);
  return res.json() as Promise<{ items: Product[] }>;
}

/** Client-side fetch — debounced typeahead call, driven by whatever the visitor is currently
 * typing. Public GET, no credentials needed. */
export async function fetchSearchSuggestions(query: string, limit = 6) {
  const params = new URLSearchParams({ q: query, limit: String(limit) });
  const res = await fetch(`${apiBaseUrl()}/api/products/storefront/suggest?${params.toString()}`);
  if (!res.ok) throw new Error(`Search-suggest fetch failed (${res.status})`);
  return res.json() as Promise<SearchSuggestions>;
}

/** Client-side fetch — shown when the search overlay opens with an empty query. */
export async function fetchPopularSearches(limit = 8) {
  const res = await fetch(`${apiBaseUrl()}/api/products/storefront/popular-searches?limit=${limit}`);
  if (!res.ok) throw new Error(`Popular-searches fetch failed (${res.status})`);
  return res.json() as Promise<{ queries: string[] }>;
}

/** One of the hand-pickable lists (related / frequentlyBought / crossSell / upsell / recommended): the admin's picks, or
 * the automatic list when none are picked. Short cache like the other recommendation calls. */
export function getProductRail(productId: string, key: "related" | "frequentlyBought" | "crossSell" | "upsell" | "recommended") {
  return storefrontFetch<{ source: "curated" | "auto"; items: Product[] }>(`/api/products/${encodeURIComponent(productId)}/rail/${key}`, REVALIDATE_SECONDS, [`product:${productId}`]).then(cardProducts);
}

/** The live campaign landing page at /lp/<slug>, or null when there is none — the route then shows the product's own
 * landing page. Never cached: publishing or unpublishing must show at once, and an ad sends people here at any moment. */
export async function getPublicLandingPage(slug: string): Promise<PublicLandingPage | null> {
  const res = await fetch(`${apiBaseUrl()}/api/landing-pages/public/${encodeURIComponent(slug)}`, { cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Storefront fetch failed (${res.status}): landing page ${slug}`);
  return ((await res.json()) as { page: PublicLandingPage }).page;
}
