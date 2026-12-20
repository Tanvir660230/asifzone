import { Prisma } from "@prisma/client";
import { normalizeBdPhone, PHONE_REGEX, toAsciiDigits } from "@clothing-brand/shared";
import type { AdminReviewListQuery, CreateReviewInput, FeaturedReview, FeaturedReviewsQuery, ReviewListQuery } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { paginate } from "../../lib/paginate";
import { invalidateCache as invalidateProductCache } from "../products/product.service";

type BreakdownCounts = Record<"5" | "4" | "3" | "2" | "1", number>;
const EMPTY_BREAKDOWN_COUNTS: BreakdownCounts = { "5": 0, "4": 0, "3": 0, "2": 0, "1": 0 };

/** Recomputes Product.avgRating/reviewCount from APPROVED reviews only — called after any
 * moderation action or delete so the denormalized fields never drift from real approved reviews. */
export async function recomputeProductRating(productId: string) {
  const agg = await prisma.productReview.aggregate({
    where: { productId, status: "APPROVED" },
    _avg: { rating: true },
    _count: true,
  });
  await prisma.product.update({
    where: { id: productId },
    data: { avgRating: agg._avg.rating ?? 0, reviewCount: agg._count },
  });
  // The storefront's getProductBySlug/listStorefrontProducts reads go through a Redis cache
  // keyed by product — without this, an approved review's rating stays stale on the storefront
  // for the rest of the cache TTL.
  await invalidateProductCache({ productId });
}

async function getRatingBreakdown(productId: string) {
  const rows = await prisma.productReview.groupBy({
    by: ["rating"],
    where: { productId, status: "APPROVED" },
    _count: true,
  });
  const counts = { ...EMPTY_BREAKDOWN_COUNTS };
  let total = 0;
  let sum = 0;
  for (const row of rows) {
    const key = String(row.rating) as keyof typeof counts;
    if (key in counts) counts[key] = row._count;
    total += row._count;
    sum += row.rating * row._count;
  }
  return { average: total > 0 ? sum / total : 0, count: total, counts };
}

export async function listReviewsForProduct(query: ReviewListQuery) {
  const where = { productId: query.productId, status: "APPROVED" as const };
  const [page, breakdown] = await Promise.all([
    paginate(
      query,
      (p) => prisma.productReview.findMany({ where, orderBy: { createdAt: "desc" }, ...p }),
      () => prisma.productReview.count({ where }),
    ),
    getRatingBreakdown(query.productId),
  ]);
  return { ...page, breakdown };
}

export async function getMyReviewForProduct(customerId: string, productId: string) {
  return prisma.productReview.findUnique({ where: { productId_customerId: { productId, customerId } } });
}

/** A "verified purchase" is computed once, at submission time, from real order history — a
 * DELIVERED order containing any variant of this product. OrderItem has no hard FK to
 * ProductVariant (see schema comment), so this is a two-step lookup rather than a single join. */
async function hasDeliveredPurchase(customerId: string, productId: string) {
  const variantIds = (await prisma.productVariant.findMany({ where: { productId }, select: { id: true } })).map(
    (v) => v.id,
  );
  if (!variantIds.length) return false;

  const match = await prisma.orderItem.findFirst({
    where: { variantId: { in: variantIds }, order: { customerId, status: "DELIVERED" } },
    select: { id: true },
  });
  return Boolean(match);
}

// Owner rule (2026-12-18): a 5★ review from a real buyer goes live on its own — moderating them one by one was the
// whole queue. Anything a person should look at first still waits: photos (they publish with it), a link or a phone
// number in the text (spam, or a rival's number), and every review under 5★.
const LINK = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|xyz|bd|io|me|link|shop|store|site|top|info)\b)/i;
/** A run of digits long enough to be a phone number, spaces/dashes/brackets allowed inside ("017 1234-5678", "+880…"). */
const DIGIT_RUN = /\+?\d[\d\s\-().]{8,}\d/g;

export function initialReviewStatus(r: { rating: number; isVerifiedPurchase: boolean; images: string[]; title?: string | null; body: string }) {
  if (r.rating !== 5 || !r.isVerifiedPurchase || r.images.length > 0) return "PENDING" as const;
  const text = toAsciiDigits(`${r.title ?? ""} ${r.body}`);
  const hasPhone = (text.match(DIGIT_RUN) ?? []).some((run) => PHONE_REGEX.test(normalizeBdPhone(run)));
  if (LINK.test(text) || hasPhone) return "PENDING" as const;
  return "APPROVED" as const;
}

export async function createReview(customerId: string, input: CreateReviewInput) {
  const product = await prisma.product.findUnique({ where: { id: input.productId }, select: { id: true } });
  if (!product) throw AppError.notFound("Product not found");

  const existing = await getMyReviewForProduct(customerId, input.productId);
  if (existing) throw AppError.conflict("You've already reviewed this product");

  const customer = await prisma.customer.findUnique({ where: { id: customerId }, select: { name: true } });
  if (!customer) throw AppError.notFound("Customer not found");

  const isVerifiedPurchase = await hasDeliveredPurchase(customerId, input.productId);
  const draft = { rating: input.rating, title: input.title ?? null, body: input.body, images: input.images ?? [], isVerifiedPurchase };

  try {
    const review = await prisma.productReview.create({
      data: { ...draft, productId: input.productId, customerId, customerName: customer.name, status: initialReviewStatus(draft) },
    });
    if (review.status === "APPROVED") await recomputeProductRating(review.productId);
    return review;
  } catch (err) {
    // A concurrent double-submit (double-click, retry) can race past the getMyReviewForProduct
    // check above — the productId_customerId unique constraint is the real backstop, caught here
    // so it still surfaces as the same friendly message rather than a generic 409.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw AppError.conflict("You've already reviewed this product");
    }
    throw err;
  }
}

// --- admin ---

export async function listReviewsAdmin(query: AdminReviewListQuery) {
  const where: Prisma.ProductReviewWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.ratingMin || query.ratingMax ? { rating: { gte: query.ratingMin, lte: query.ratingMax } } : {}),
  };
  return paginate(
    query,
    (p) =>
      prisma.productReview.findMany({
        where,
        include: { product: { select: { id: true, name: true, slug: true } }, customer: { select: { phone: true } } },
        orderBy: { createdAt: "desc" },
        ...p,
      }),
    () => prisma.productReview.count({ where }),
  );
}

async function getReviewById(id: string) {
  const review = await prisma.productReview.findUnique({ where: { id } });
  if (!review) throw AppError.notFound("Review not found");
  return review;
}

export async function moderateReview(id: string, status: "APPROVED" | "REJECTED") {
  const review = await getReviewById(id);
  await prisma.productReview.update({ where: { id }, data: { status } });
  // Recompute regardless of direction (APPROVED needs it counted; flipping an already-APPROVED
  // review to REJECTED needs it uncounted) rather than only on one transition.
  if (status === "APPROVED" || review.status === "APPROVED") {
    await recomputeProductRating(review.productId);
  }
  return prisma.productReview.findUnique({ where: { id }, include: { product: { select: { id: true, name: true, slug: true } } } });
}

/** The owner's say on whether a review may be quoted on its own. It stays in the product's list and in the rating either way. */
export async function setReviewFeature(id: string, canFeature: boolean) {
  await getReviewById(id);
  return prisma.productReview.update({ where: { id }, data: { canFeature }, include: { product: { select: { id: true, name: true, slug: true } } } });
}

/** Approve or reject many at once. Each product's rating is recomputed once, and only where a review entered or left
 * APPROVED — the same rule as moderateReview, without a recompute per review. */
export async function bulkModerateReviews(ids: string[], status: "APPROVED" | "REJECTED") {
  const changing = await prisma.productReview.findMany({ where: { id: { in: ids }, status: { not: status } }, select: { id: true, productId: true, status: true } });
  if (!changing.length) return { updated: 0 };
  await prisma.productReview.updateMany({ where: { id: { in: changing.map((r) => r.id) } }, data: { status } });
  const products = new Set(changing.filter((r) => status === "APPROVED" || r.status === "APPROVED").map((r) => r.productId));
  for (const productId of products) await recomputeProductRating(productId);
  return { updated: changing.length };
}

export async function deleteReview(id: string) {
  const review = await getReviewById(id);
  await prisma.productReview.delete({ where: { id } });
  if (review.status === "APPROVED") {
    await recomputeProductRating(review.productId);
  }
}

/** "Rahim Uddin" → "Rahim U." — reviews are shown publicly beyond the product page, so never the full name. */
function publicName(name: string) {
  const [first, ...rest] = name.trim().split(/\s+/);
  const last = rest.at(-1);
  return last ? `${first} ${last[0]!.toUpperCase()}.` : (first ?? "");
}

/** Approved, written reviews across the store for the homepage's "Customer reviews" section — newest first, only for
 * products a shopper can still open. */
export async function listFeaturedReviews(query: FeaturedReviewsQuery): Promise<FeaturedReview[]> {
  const reviews = await prisma.productReview.findMany({
    where: {
      status: "APPROVED",
      canFeature: true,
      rating: { gte: query.minRating },
      body: { not: "" },
      product: { status: "PUBLISHED", deletedAt: null, isActive: true },
    },
    orderBy: [{ createdAt: "desc" }],
    take: query.count,
    include: { product: { select: { name: true, slug: true, images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true } } } } },
  });
  return reviews.map((r) => ({
    id: r.id,
    rating: r.rating,
    title: r.title,
    body: r.body,
    customerName: publicName(r.customerName),
    isVerifiedPurchase: r.isVerifiedPurchase,
    productName: r.product.name,
    productSlug: r.product.slug,
    productImageUrl: r.product.images[0]?.url ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}
