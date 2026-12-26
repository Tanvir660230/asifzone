import { z } from "zod";
import { blankToNull, nullableCuid, nullableDate, nullableNumber, nullableString, paginationQuerySchema, slugSchema } from "./common";
import { PRODUCT_TYPE_KEYS } from "../config/product-types";
import { productFaqsSchema, productRelationsSchema, sectionLayerSchema } from "../sections";
import { normalizeSearchKeyword } from "../search-synonyms";

export const brandTierEnum = z.enum(["PREMIUM", "PLATINUM", "LUXURY"]);

export const productTypeEnum = z.enum(PRODUCT_TYPE_KEYS);

export const PRODUCT_STATUSES = ["DRAFT", "READY", "PUBLISHED", "UNPUBLISHED"] as const;
export const productStatusEnum = z.enum(PRODUCT_STATUSES);
export type ProductStatus = z.infer<typeof productStatusEnum>;

/** A composition line: a catalog material or a product-specific name (exactly one), optionally with a percentage. */
export const productMaterialSchema = z
  .object({
    materialId: z.preprocess(blankToNull, z.string().min(1).nullable().optional()),
    customName: z.preprocess((v) => (typeof v === "string" ? v.trim() || null : v), z.string().max(80).nullable().optional()),
    percentage: z.preprocess(blankToNull, z.number().gt(0).max(100).nullable().optional()),
  })
  .superRefine((m, ctx) => {
    if (Boolean(m.materialId) === Boolean(m.customName)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Pick a material or type a custom one", path: ["materialId"] });
    }
  });

const httpUrl = (max = 2000) =>
  z.preprocess(
    blankToNull,
    z
      .string()
      .max(max)
      .regex(/^https?:\/\/\S+$/i, "Must start with http:// or https://")
      .nullable()
      .optional(),
  );

export const createVariantSchema = z.object({
  id: z.string().cuid().optional(),
  sku: z.string().min(1).max(64),
  barcode: nullableString(64),
  // Optional here: whether a size is required depends on the product type, which refineProductByType
  // enforces (types without a size dimension fall back to NO_SIZE_VALUE). Left undefined — not
  // defaulted to "" — so a partial variant update can't be mistaken for "clear the size".
  size: z.string().max(32).optional(),
  sizeLabel: nullableString(32),
  color: nullableString(48),
  colorHex: z.preprocess(
    blankToNull,
    z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .nullable()
      .optional(),
  ),
  price: nullableNumber(),
  /** "Was" price for this variant; must be above its selling price when both are set. */
  compareAtPrice: nullableNumber(),
  costPrice: nullableNumber(),
  /** Never below 0 for a new variant (the refinements below). An existing one (`id`) may carry a negative stock: a
   * fill-to-order variant sold beyond its filled bottles sits below zero (docs/STOCK_HUB.md §3), and saving its product
   * must still validate. The server refuses any change that would take stock below zero (inventory.service). */
  stock: z.number().int().default(0),
  /** On an update of an existing variant: the stock value the editor last saw. The server applies `stock` only as a
   * compare-and-set against it, so a stale form can never overwrite a sale that happened meanwhile
   * (docs/INVENTORY_INVARIANTS.md rule 6). Ignored for new variants. */
  expectedStock: z.number().int().optional(),
  weight: nullableNumber(),
  /** An inactive variant is hidden from the storefront and refused at checkout; it keeps its history. */
  isActive: z.boolean().optional(),
  /** Ships free, overriding the product's freeDelivery for this variant; null = follow the product. */
  freeDelivery: z.boolean().nullable().optional(),
  /** Shown and sold as sold out whatever its stock (withMarkedSoldOut). */
  markedSoldOut: z.boolean().optional(),
  /** "Sell what's left": this size sells only what is on the shelf even when its product sells past it (a size that is not
   * made again). null = follow the product; left out = unchanged. Rules that sell past the shelf are set on the Stock page. */
  stockPolicy: z.literal("TRACKED").nullable().optional(),
  /** Legacy single image. Sent alone (older clients) it means "this variant's gallery is exactly this image". */
  imageId: nullableCuid(),
  /** The variant's gallery in display order; the first is its primary image. Wins over `imageId` when present. */
  imageIds: z.array(z.string().min(1)).max(20).refine((ids) => new Set(ids).size === ids.length, "An image can only be listed once").optional(),
  attributeValueIds: z.array(z.string().cuid()).default([]),
});

/** A variant's compare-at price only makes sense above what it actually sells for. */
const variantWithRules = createVariantSchema
  .refine((v) => v.price == null || v.compareAtPrice == null || v.compareAtPrice > v.price, {
    message: "Compare-at price must be higher than the variant price",
    path: ["compareAtPrice"],
  })
  .refine((v) => Boolean(v.id) || v.stock >= 0, { message: "Stock can't be below 0", path: ["stock"] });

/** A variant in a product update. Same rules, but `stock` and `attributeValueIds` are optional *without* defaults: with the create
 * schema's defaults, a variant listed without them was written back as stock 0 and with its option links cleared. An existing
 * variant (`id`) may also omit `sku`; a new one still needs it. */
const updateVariantSchema = createVariantSchema.extend({
  sku: z.string().min(1).max(64).optional(),
  stock: z.number().int().optional(),
  attributeValueIds: z.array(z.string().cuid()).optional(),
});
const variantUpdateWithRules = updateVariantSchema
  .refine((v) => v.price == null || v.compareAtPrice == null || v.compareAtPrice > v.price, {
    message: "Compare-at price must be higher than the variant price",
    path: ["compareAtPrice"],
  })
  .refine((v) => Boolean(v.id) || Boolean(v.sku), { message: "A new variant needs a SKU", path: ["sku"] })
  .refine((v) => Boolean(v.id) || v.stock == null || v.stock >= 0, { message: "Stock can't be below 0", path: ["stock"] });

/** One search tag as stored — the same normalization storefront search applies to what a shopper types, so a tag
 * matches exactly (see buildFieldSearchOr). */
export const normalizeProductTag = normalizeSearchKeyword;

/** Search tags: blanks and duplicates (after normalization) dropped. */
const productTagsSchema = z
  .array(z.string().max(60))
  .max(40, "At most 40 tags")
  .transform((tags) => [...new Set(tags.map(normalizeProductTag).filter(Boolean))]);

export const baseProductSchema = z.object({
  name: z.string().min(1).max(200),
  slug: z.preprocess((v) => (v === "" ? undefined : v), slugSchema.optional()),
  description: z.string().max(20_000).default(""),
  shortDescription: nullableString(300),
  /** Product sticker: the big name ("Haven Jacket") and the dark tag ("Sleeveless"). Empty: the product name, no tag. */
  labelName: nullableString(60),
  labelTag: nullableString(30),
  sortOrder: z.number().int().default(0),
  categoryId: z.string().cuid(),
  /** "Also show in": extra categories the product is listed in besides its home `categoryId` (a unisex item under both
   * Men and Women). Omitted on a partial update = keep the current list; [] clears it. */
  additionalCategoryIds: z.array(z.string().cuid()).max(20).optional(),
  /** The product's type row. Omitted on a partial update = keep the current type. */
  typeId: z.string().min(1).optional(),
  /** Deprecated: the legacy enum. Only read when `typeId` is absent (stale clients), to find the matching system type. */
  productType: productTypeEnum.optional(),
  attributes: z
    .record(z.string(), z.unknown())
    .refine((a) => JSON.stringify(a).length <= 100_000, "Attributes are too large")
    .nullable()
    .optional(),
  brand: nullableString(120),
  brandTier: brandTierEnum.default("PREMIUM"),
  basePrice: z.number().positive(),
  compareAtPrice: nullableNumber(),
  costPrice: nullableNumber(),
  taxRate: z.preprocess(blankToNull, z.number().min(0).max(100).nullable().optional()),
  trackInventory: z.boolean().default(true),
  /** Ships free. Shipping is waived only when every line of a cart is a free-delivery product (shipping engine,
   * docs/ORDER_ADJUSTMENTS.md §2) — a server-side pricing input, snapshotted per order line, never read back by old orders. */
  freeDelivery: z.boolean().default(false),
  /** The whole product shown and sold as sold out whatever its stock (withMarkedSoldOut). */
  markedSoldOut: z.boolean().default(false),
  /** Courier-note rules ticked on this product ("perfume — don't open"), on top of its category's. Sent whole; omit to leave
   * them alone. Read when a courier is booked, never by old bookings. */
  courierNoteRuleIds: z.array(z.string().min(1).max(40)).max(20).optional(),
  lowStockThreshold: z.number().int().min(0).default(5),
  restockDate: nullableDate(),
  /** Legacy switch, kept for older clients: true = PUBLISHED, false = UNPUBLISHED, unless `status` is sent. */
  isActive: z.boolean().optional(),
  /** Moving to READY or PUBLISHED is refused while a required completeness check is missing. */
  status: productStatusEnum.optional(),
  isFeatured: z.boolean().default(false),
  seoTitle: nullableString(200),
  seoDescription: nullableString(500),
  focusKeyword: nullableString(120),
  /** Extra words this product should be found by in storefront search (e.g. "ator", "আতর"). Sent whole; omit to leave them alone. */
  tags: productTagsSchema.optional(),
  ogTitle: nullableString(200),
  ogDescription: nullableString(500),
  ogImageUrl: httpUrl(),
  canonicalUrl: httpUrl(),
  carePresetId: z.preprocess(blankToNull, z.string().min(1).nullable().optional()),
  /** The product's own care steps; when set (non-empty) they replace the preset's. null/[] clears the override. */
  careOverride: z.array(z.string().trim().min(1).max(300)).max(30).nullable().optional(),
  /** This product's page-section overrides (and its own highlights / what's included / video / warranty text). Sent
   * whole: sections not listed lose their override and inherit again. Omit to leave them alone. */
  sections: sectionLayerSchema.optional(),
  /** The product's FAQ, in order. Sent whole; omit to leave it alone. */
  faqs: productFaqsSchema.optional(),
  /** Hand-picked recommendation lists. Only the kinds sent are replaced; omit to leave them all alone. */
  relations: productRelationsSchema.optional(),
  materials: z
    .array(productMaterialSchema)
    .max(12)
    .refine(
      (rows) => rows.reduce((sum, r) => sum + (r.percentage ?? 0), 0) <= 100.005,
      "Material percentages add up to more than 100%",
    )
    .optional(),
  variants: z.array(variantWithRules).min(1, "At least one variant is required"),
});

export const createProductSchema = baseProductSchema;

// Type-dependent rules (required size/colour, attribute types, size-guide shape) aren't here any more:
// they depend on the product type's template, which is data. See validateProductAgainstConfig.
// Every field is optional on update, defaults included. A field that keeps its `.default()` here is *filled in* when a client leaves
// it out, so a partial update (say, just a new price) would silently reset the description to "", the brand tier, the low-stock
// threshold, the "featured" flag and so on. The editor always sends the whole form, which hid this from it.
export const updateProductSchema = baseProductSchema.partial().extend({
  variants: z.array(variantUpdateWithRules).min(1, "At least one variant is required").optional(),
});

/** Admin product list (Blueprint V2 P4): stock state over a product's active variants — out = none in stock, low = some
 * variant at or below the product's low-stock threshold (or out while others aren't). */
export const productStockFilterEnum = z.enum(["out", "low"]);
export const productListSortEnum = z.enum(["newest", "updated", "name", "price", "-price"]);

export const productListQuerySchema = paginationQuerySchema.extend({
  categoryId: z.string().cuid().optional(),
  status: productStatusEnum.optional(),
  typeId: z.string().min(1).optional(),
  search: z.string().min(1).max(200).optional(),
  trashed: z.coerce.boolean().optional(),
  stock: productStockFilterEnum.optional(),
  sort: productListSortEnum.default("newest"),
});

/** What the admin list adds to each product: how complete it is (the editor's meter) and its stock state. */
export interface ProductListExtras {
  completeness: { score: number; missing: string[] } | null;
  stockState: "IN_STOCK" | "LOW_STOCK" | "OUT_OF_STOCK" | "UNLIMITED";
  totalStock: number;
}

export const updateImageAltTextSchema = z.object({ altText: z.string().min(1).max(300) });

/** Alt text and caption for one image; either can be sent alone. A blank caption clears it. */
export const updateImageSchema = z
  .object({ altText: z.string().trim().min(1).max(300).optional(), caption: nullableString(300) })
  .refine((v) => v.altText !== undefined || v.caption !== undefined, "Send an alt text or a caption");
export const reorderImagesSchema = z.object({ imageIds: z.array(z.string().cuid()).min(1) });

export const bulkProductIdsSchema = z.object({ ids: z.array(z.string().cuid()).min(1).max(500) });
/** `status` is the real field; `isActive` (true = publish, false = unpublish) is the legacy form, kept for older clients. */
export const bulkProductStatusSchema = bulkProductIdsSchema
  .extend({ status: productStatusEnum.optional(), isActive: z.boolean().optional() })
  .refine((v) => v.status !== undefined || v.isActive !== undefined, "Send a status");
export const bulkProductCategorySchema = bulkProductIdsSchema.extend({ categoryId: z.string().cuid() });

export type UpdateImageAltTextInput = z.infer<typeof updateImageAltTextSchema>;
export type UpdateImageInput = z.infer<typeof updateImageSchema>;
export type BulkProductIdsInput = z.infer<typeof bulkProductIdsSchema>;
export type BulkProductStatusInput = z.infer<typeof bulkProductStatusSchema>;
export type BulkProductCategoryInput = z.infer<typeof bulkProductCategorySchema>;

export const productSortEnum = z.enum(["newest", "best_selling", "price_asc", "price_desc", "relevance"]);

function csvToArray(value: unknown) {
  if (typeof value === "string" && value.length > 0) return value.split(",");
  return undefined;
}

export const storefrontProductQuerySchema = paginationQuerySchema.extend({
  category: slugSchema.optional(),
  search: z.string().min(1).max(200).optional(),
  featured: z.coerce.boolean().optional(),
  sort: productSortEnum.default("newest"),
  sizes: z.preprocess(csvToArray, z.array(z.string()).optional()),
  colors: z.preprocess(csvToArray, z.array(z.string()).optional()),
  minPrice: z.coerce.number().nonnegative().optional(),
  maxPrice: z.coerce.number().nonnegative().optional(),
});

export const storefrontFacetsQuerySchema = z.object({
  category: slugSchema.optional(),
  search: z.string().min(1).max(200).optional(),
});

export const suggestQuerySchema = z.object({
  q: z.string().min(1).max(200),
  limit: z.coerce.number().int().min(1).max(10).default(6),
});

export const popularSearchesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(20).default(8),
});

export const productsByIdsQuerySchema = z.object({
  ids: z.preprocess(csvToArray, z.array(z.string().cuid()).min(1).max(50)),
});

export const trendingQuerySchema = z.object({
  minPrice: z.coerce.number().nonnegative().optional(),
  maxPrice: z.coerce.number().nonnegative().optional(),
  limit: z.coerce.number().int().min(1).max(20).default(8),
});

export const recommendedQuerySchema = z.object({
  categoryIds: z.preprocess(csvToArray, z.array(z.string().cuid()).min(1)),
  exclude: z.string().cuid().optional(),
  limit: z.coerce.number().int().min(1).max(20).default(8),
});

export type ProductListQuery = z.infer<typeof productListQuerySchema>;
export type StorefrontProductQuery = z.infer<typeof storefrontProductQuerySchema>;
export type StorefrontFacetsQuery = z.infer<typeof storefrontFacetsQuerySchema>;
export type SuggestQuery = z.infer<typeof suggestQuerySchema>;
export type PopularSearchesQuery = z.infer<typeof popularSearchesQuerySchema>;
export type ProductsByIdsQuery = z.infer<typeof productsByIdsQuerySchema>;
export type TrendingQuery = z.infer<typeof trendingQuerySchema>;
export type RecommendedQuery = z.infer<typeof recommendedQuerySchema>;
export type ProductSort = z.infer<typeof productSortEnum>;
export type CreateVariantInput = z.infer<typeof createVariantSchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type BrandTier = z.infer<typeof brandTierEnum>;
