import type { Product, ProductVariant } from "@clothing-brand/shared";
import { stripHtml } from "./format";

/**
 * The Google Merchant Center product feed (RSS 2.0 + the `g:` namespace), served at /feeds/google-merchant.xml. Merchant
 * Center fetches it on a schedule; Shopping ads, Performance Max and dynamic remarketing show what it lists.
 *
 * One row per active VARIANT (`g:id` = variant id, `g:item_group_id` = product id): the same ids the Google Ads tag sends
 * (lib/pixels/google.ts), so a remarketing ad shows the very item a shopper viewed or left in the cart. Prices and stock
 * are the server-resolved ones every storefront read carries (`pricing`, `availability`); this never recomputes them.
 *
 * Left out: a product with no image (Google rejects it) and inactive variants. Shipping and returns are set once in
 * Merchant Center, not per row. Meta (Commerce Manager) and TikTok (Catalog Manager) read this same Google-format feed.
 */

export interface FeedContext {
  siteUrl: string;
  storeName: string;
  currency: string;
  /** Turns a stored media reference into an absolute URL (lib/runtime-config.ts absoluteMediaUrl). */
  mediaUrl: (ref: string) => string | null;
  /** For the new-arrival label; defaults to now. */
  now?: Date;
}

const MAX_TITLE = 150;
const MAX_DESCRIPTION = 5000;
const MAX_EXTRA_IMAGES = 10;

function xml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Rich-text descriptions are HTML: drop the tags and decode entities, so Google shows "Soft & light", not "&amp;". */
function plainText(html: string): string {
  return stripHtml(html)
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
      if (code[0] === "#") {
        const n = code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
      }
      return ENTITIES[code.toLowerCase()] ?? whole;
    })
    .replace(/\s+/g, " ")
    .trim();
}

const clip =(value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value);
const money = (amount: number, currency: string) => `${amount.toFixed(2)} ${currency}`;
const present = (value: string | null | undefined) => (value && value.trim() ? value.trim() : null);

function variantImages(product: Product, variant: ProductVariant): string[] {
  const byId = new Map(product.images.map((img) => [img.id, img.url]));
  const own = [variant.imageId, ...(variant.images ?? []).sort((a, b) => a.sortOrder - b.sortOrder).map((i) => i.imageId)]
    .filter((id): id is string => Boolean(id))
    .map((id) => byId.get(id))
    .filter((url): url is string => Boolean(url));
  const gallery = [...product.images].sort((a, b) => a.sortOrder - b.sortOrder).map((img) => img.url);
  return [...new Set([...own, ...gallery])];
}

/** The `g:` fields of one variant, or null when Google would reject the row. */
export function feedItem(product: Product, variant: ProductVariant, ctx: FeedContext): Record<string, string | string[]> | null {
  const images = variantImages(product, variant)
    .map((ref) => ctx.mediaUrl(ref))
    .filter((url): url is string => Boolean(url));
  const [mainImage, ...moreImages] = images;
  if (!mainImage) return null;

  const pricing = product.pricing?.variants[variant.id];
  const selling = pricing?.selling ?? Number(variant.price ?? product.basePrice);
  if (!Number.isFinite(selling) || selling <= 0) return null;
  const was = pricing ? pricing.compareAt : null;
  const onSale = was !== null && was > selling;

  const sellable = product.availability?.variants[variant.id]?.sellable ?? variant.stock > 0;
  const color = present(variant.color);
  const size = present(variant.sizeLabel) ?? present(variant.size);
  const multiple = product.variants.filter((v) => v.isActive !== false).length > 1;
  const suffix = multiple ? [color, size].filter(Boolean).join(" / ") : "";
  const currency = product.pricing?.currency ?? ctx.currency;

  return {
    "g:id": variant.id,
    "g:item_group_id": product.id,
    "g:title": clip(suffix ? `${product.name} - ${suffix}` : product.name, MAX_TITLE),
    "g:description": clip(plainText(product.description) || present(product.shortDescription) || product.name, MAX_DESCRIPTION),
    "g:link": `${ctx.siteUrl}/product/${encodeURIComponent(product.slug)}`,
    "g:image_link": mainImage,
    "g:additional_image_link": moreImages.slice(0, MAX_EXTRA_IMAGES),
    "g:availability": sellable ? "in_stock" : "out_of_stock",
    "g:price": money(onSale ? was! : selling, currency),
    ...(onSale ? { "g:sale_price": money(selling, currency) } : {}),
    "g:brand": present(product.brand) ?? ctx.storeName,
    "g:condition": "new",
    ...(present(variant.barcode) ? { "g:gtin": variant.barcode!.trim() } : { "g:identifier_exists": "no" }),
    ...(present(variant.sku) ? { "g:mpn": variant.sku.trim() } : {}),
    ...(color ? { "g:color": color } : {}),
    ...(size ? { "g:size": size } : {}),
    ...(product.category?.name ? { "g:product_type": product.category.name } : {}),
    ...customLabels(product, variant, { onSale, selling, now: ctx.now ?? new Date() }),
  };
}

const NEW_ARRIVAL_DAYS = 30;
const PRICE_BANDS: Array<[number, string]> = [
  [500, "under-500"],
  [1000, "500-999"],
  [2000, "1000-1999"],
  [Infinity, "2000-plus"],
];

/** Campaign-splitting labels, filled from the store's own data so the owner never edits them by hand. Google Merchant,
 * Meta and TikTok catalogs all read `custom_label_0..4` from this feed (product sets / listing groups):
 *   0 offer: on-sale | full-price
 *   1 stock: in-stock | low-stock | out-of-stock (the server's stock state for this variant)
 *   2 new-arrival when the product was added in the last 30 days, else regular
 *   3 price band of the current selling price */
export function customLabels(product: Product, variant: ProductVariant, facts: { onSale: boolean; selling: number; now: Date }): Record<string, string> {
  const state = product.availability?.variants[variant.id]?.state;
  const stock = state === "OUT_OF_STOCK" ? "out-of-stock" : state === "LOW_STOCK" ? "low-stock" : "in-stock";
  const ageDays = (facts.now.getTime() - new Date(product.createdAt).getTime()) / 86_400_000;
  return {
    "g:custom_label_0": facts.onSale ? "on-sale" : "full-price",
    "g:custom_label_1": stock,
    "g:custom_label_2": Number.isFinite(ageDays) && ageDays <= NEW_ARRIVAL_DAYS ? "new-arrival" : "regular",
    "g:custom_label_3": PRICE_BANDS.find(([max]) => facts.selling < max)![1],
  };
}

export function buildGoogleMerchantFeed(products: Product[], ctx: FeedContext): string {
  const items = products.flatMap((product) =>
    product.variants
      .filter((v) => v.isActive !== false)
      .map((variant) => feedItem(product, variant, ctx))
      .filter((item): item is NonNullable<typeof item> => item !== null),
  );
  const body = items
    .map((item) => {
      const fields = Object.entries(item).flatMap(([tag, value]) => (Array.isArray(value) ? value : [value]).map((v) => `      <${tag}>${xml(v)}</${tag}>`));
      return `    <item>\n${fields.join("\n")}\n    </item>`;
    })
    .join("\n");
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">`,
    `  <channel>`,
    `    <title>${xml(ctx.storeName)}</title>`,
    `    <link>${xml(ctx.siteUrl)}</link>`,
    `    <description>${xml(`${ctx.storeName} products`)}</description>`,
    body,
    `  </channel>`,
    `</rss>`,
    "",
  ].join("\n");
}
