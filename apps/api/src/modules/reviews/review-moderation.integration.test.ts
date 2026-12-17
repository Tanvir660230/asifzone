import { describe, it, expect, afterAll } from "vitest";
import { bulkModerateReviewsSchema } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { cleanupFixtures, createStockedProduct, ownerId, RUN, trackOrder } from "../../test-fixtures";
import { createManualOrder } from "../orders/order.service";
import { bulkModerateReviews, createReview, initialReviewStatus, listReviewsAdmin } from "./review.service";

// Owner rule 2026-12-18: 5★ from a real buyer publishes itself; everything else waits, and the admin list can approve
// or reject many at once and split low ratings (1–2★) from the rest.

const customerIds: string[] = [];

afterAll(async () => {
  await prisma.productReview.deleteMany({ where: { customerId: { in: customerIds } } });
  await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

async function customer() {
  const row = await prisma.customer.create({
    data: { name: `Vitest Moderation ${RUN}`, email: `moderation-${RUN}-${customerIds.length}@example.test`, phone: `0181${String(Date.now()).slice(-7)}` },
  });
  customerIds.push(row.id);
  return row;
}

/** A customer with a DELIVERED order for the variant, so their review counts as a verified purchase. */
async function buyer(variantId: string) {
  const phone = `0191${String(Date.now()).slice(-7)}`;
  const o = await createManualOrder(
    {
      items: [{ variantId, quantity: 1 }],
      customerName: `Vitest Moderation Buyer ${RUN}`,
      customerPhone: phone,
      shippingDivision: "Dhaka",
      shippingDistrict: "Dhaka",
      shippingArea: "Uttara",
      shippingAddressLine: "House 1",
      paymentMethod: "COD",
      confirmNow: true,
    } as never,
    await ownerId(),
  );
  trackOrder(o.id);
  await prisma.order.update({ where: { id: o.id }, data: { status: "DELIVERED" } });
  const { customerId } = await prisma.order.findUniqueOrThrow({ where: { id: o.id }, select: { customerId: true } });
  return { id: customerId! };
}

describe("initialReviewStatus", () => {
  const five = { rating: 5, isVerifiedPurchase: true, images: [] as string[], title: null, body: "দারুণ, খুব ভালো লেগেছে" };

  it("publishes a verified 5★ without photos or contact details", () => {
    expect(initialReviewStatus(five)).toBe("APPROVED");
    expect(initialReviewStatus({ ...five, body: "" })).toBe("APPROVED");
  });

  it("holds anything under 5★, an unverified buyer, or photos", () => {
    expect(initialReviewStatus({ ...five, rating: 4 })).toBe("PENDING");
    expect(initialReviewStatus({ ...five, isVerifiedPurchase: false })).toBe("PENDING");
    expect(initialReviewStatus({ ...five, images: ["/uploads/reviews/a.webp"] })).toBe("PENDING");
  });

  it("holds a phone number or a link, in English or Bangla digits", () => {
    expect(initialReviewStatus({ ...five, body: "call 017 1234-5678" })).toBe("PENDING");
    expect(initialReviewStatus({ ...five, body: "নম্বর ০১৭১২৩৪৫৬৭৮" })).toBe("PENDING");
    expect(initialReviewStatus({ ...five, body: "cheaper at shop.xyz" })).toBe("PENDING");
    expect(initialReviewStatus({ ...five, title: "see https://x.test" })).toBe("PENDING");
  });
});

describe("review moderation", () => {
  it("createReview publishes a verified 5★ and counts it on the product", async () => {
    const { product, variants } = await createStockedProduct({ stocks: [5] });
    const c = await buyer(variants[0]!.id);
    const review = await createReview(c.id, { productId: product.id, rating: 5, title: null, body: "Perfect fit", images: [] });
    expect(review.status).toBe("APPROVED");
    expect(await prisma.product.findUnique({ where: { id: product.id }, select: { reviewCount: true, avgRating: true } })).toMatchObject({ reviewCount: 1, avgRating: 5 });
  });

  it("bulk approves and rejects, recounting each product once", async () => {
    const { product } = await createStockedProduct({ stocks: [5] });
    const reviews = [];
    for (const rating of [4, 3, 1]) {
      const c = await customer();
      reviews.push(await createReview(c.id, { productId: product.id, rating, title: null, body: "ok", images: [] }));
    }
    expect(reviews.every((r) => r.status === "PENDING")).toBe(true);

    expect(await bulkModerateReviews([reviews[0]!.id, reviews[1]!.id], "APPROVED")).toEqual({ updated: 2 });
    expect(await prisma.product.findUnique({ where: { id: product.id }, select: { reviewCount: true, avgRating: true } })).toMatchObject({ reviewCount: 2, avgRating: 3.5 });

    // Already-approved ids are skipped; rejecting one that was approved takes it off the product.
    expect(await bulkModerateReviews([reviews[0]!.id], "APPROVED")).toEqual({ updated: 0 });
    expect(await bulkModerateReviews([reviews[1]!.id, reviews[2]!.id], "REJECTED")).toEqual({ updated: 2 });
    expect(await prisma.product.findUnique({ where: { id: product.id }, select: { reviewCount: true, avgRating: true } })).toMatchObject({ reviewCount: 1, avgRating: 4 });
  });

  it("filters the admin list by stars and carries the reviewer's phone", async () => {
    const { product } = await createStockedProduct({ stocks: [5] });
    const low = await customer();
    const mid = await customer();
    await createReview(low.id, { productId: product.id, rating: 1, title: null, body: "bad", images: [] });
    await createReview(mid.id, { productId: product.id, rating: 3, title: null, body: "fine", images: [] });
    const mine = <T extends { productId: string }>(items: T[]) => items.filter((r) => r.productId === product.id);

    const lowList = await listReviewsAdmin({ status: "PENDING", ratingMax: 2, page: 1, pageSize: 100 });
    expect(mine(lowList.items).map((r) => r.rating)).toEqual([1]);
    expect(mine(lowList.items)[0]).toMatchObject({ customer: { phone: low.phone } });
    const restList = await listReviewsAdmin({ status: "PENDING", ratingMin: 3, page: 1, pageSize: 100 });
    expect(mine(restList.items).map((r) => r.rating)).toEqual([3]);
  });

  it("the bulk schema caps the batch", () => {
    expect(bulkModerateReviewsSchema.safeParse({ ids: [], status: "APPROVED" }).success).toBe(false);
    expect(bulkModerateReviewsSchema.safeParse({ ids: Array.from({ length: 201 }, (_, i) => `id${i}`), status: "APPROVED" }).success).toBe(false);
    expect(bulkModerateReviewsSchema.safeParse({ ids: ["a"], status: "PENDING" }).success).toBe(false);
  });
});
