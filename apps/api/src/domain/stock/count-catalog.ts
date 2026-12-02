/**
 * "Add to this count" (owner 2026-12-02): while counting, the whole shop can be searched and anything added — a cycle
 * count picks only what is due, and the owner found a jacket on the shelf that wasn't on it. Every word must be found
 * somewhere (name, category, a size's SKU, size or colour), so "light ash full" finds the Light Ash full-sleeve and
 * "black full xl" marks its XL. A product that isn't stock-tracked is listed too, so the counter learns why it can't be
 * counted instead of thinking it is missing. A blind counter never sees the books' figures here either.
 */
import type { Prisma } from "@prisma/client";
import type { CountCatalogCategory, CountCatalogProduct, CountCatalogResult } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { financeError } from "../finance/finance-values";
import { expectedNow, seesExpected, type CountViewer } from "./count-session-shared";
import { imagesFor } from "./stock-images";

const MAX_PRODUCTS = 15;
const MAX_WORDS = 6;

const wordsOf = (q: string) => q.trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, MAX_WORDS);
const has = (text: string, w: string) => text.toLowerCase().includes(w);

/** Sizes worth counting: on sale, or off sale but the books still hold some. */
export const countableSizeWhere: Prisma.ProductVariantWhereInput = { OR: [{ isActive: true }, { stock: { not: 0 } }] };

export async function searchCountCatalog(id: string, q: string, viewer: CountViewer): Promise<CountCatalogResult> {
  const session = await prisma.stockCountSession.findUnique({ where: { id }, select: { blind: true } });
  if (!session) throw financeError(404, "COUNT_SESSION_NOT_FOUND", "Count not found");
  const words = wordsOf(q);
  if (!words.length) return { products: [], categories: [] };

  const contains = (w: string) => ({ contains: w, mode: "insensitive" as const });
  const rows = await prisma.product.findMany({
    where: {
      deletedAt: null,
      AND: words.map((w) => ({
        OR: [
          { name: contains(w) },
          { category: { name: contains(w) } },
          { variants: { some: { OR: [{ sku: contains(w) }, { size: contains(w) }, { color: contains(w) }] } } },
        ],
      })),
    },
    // Countable ones first; then by name.
    orderBy: [{ trackInventory: "desc" }, { name: "asc" }],
    take: MAX_PRODUCTS,
    select: {
      id: true, name: true, status: true, trackInventory: true, fillToOrder: true,
      category: { select: { name: true } },
      variants: { where: countableSizeWhere, orderBy: [{ sortOrder: "asc" }, { sku: "asc" }], select: { id: true, size: true, color: true, sku: true, isActive: true } },
    },
  });

  const variantIds = rows.flatMap((p) => p.variants.map((v) => v.id));
  const [onCount, books, images, categories] = await Promise.all([
    prisma.stockCountSessionLine.findMany({ where: { sessionId: id, variantId: { in: variantIds } }, select: { variantId: true } }),
    seesExpected(viewer, session.blind) ? expectedNow(prisma, variantIds) : Promise.resolve(null),
    imagesFor(rows.map((p) => p.variants[0]?.id).filter((v): v is string => Boolean(v))),
    matchingCategories(id, words),
  ]);
  const on = new Set(onCount.map((l) => l.variantId));

  const products = rows.map((p): CountCatalogProduct => {
    const productText = `${p.name} ${p.category?.name ?? ""}`;
    return {
      productId: p.id,
      name: p.name,
      categoryName: p.category?.name ?? null,
      imageUrl: p.variants[0] ? (images.get(p.variants[0].id) ?? null) : null,
      status: p.status,
      tracked: p.trackInventory,
      fillToOrder: p.fillToOrder,
      variants: p.variants.map((v) => ({
        variantId: v.id,
        size: v.size,
        color: v.color,
        sku: v.sku,
        active: v.isActive,
        onCount: on.has(v.id),
        // A size is a whole word: "xl" is the XL, not the XXL.
        matches: words.every((w) => has(`${productText} ${v.sku} ${v.color}`, w) || v.size.toLowerCase() === w),
        books: books?.get(v.id)?.expected ?? null,
      })),
    };
  });
  return { products, categories };
}

/** A category whose name holds every word ("jacket"), with how many of its sizes aren't on the count yet. */
async function matchingCategories(id: string, words: string[]): Promise<CountCatalogCategory[]> {
  const cats = await prisma.category.findMany({
    where: { deletedAt: null, AND: words.map((w) => ({ name: { contains: w, mode: "insensitive" as const } })) },
    take: 3,
    select: { id: true, name: true },
  });
  return Promise.all(
    cats.map(async (c) => {
      const productWhere = { categoryId: c.id, deletedAt: null, trackInventory: true };
      const [products, notOnCount] = await Promise.all([
        prisma.product.count({ where: productWhere }),
        prisma.productVariant.count({ where: { product: productWhere, ...countableSizeWhere, countSessionLines: { none: { sessionId: id } } } }),
      ]);
      return { categoryId: c.id, name: c.name, products, notOnCount };
    }),
  ).then((list) => list.filter((c) => c.products > 0));
}
