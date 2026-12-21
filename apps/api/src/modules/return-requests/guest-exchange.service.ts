import type { GuestExchangeOptions, GuestExchangeRequestInput } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { createReturnRequest } from "./return-request.service";

/**
 * Exchange request without an account. Most shoppers order as guests, so the order page they reach from Track your order
 * (order number + the phone on the order) is where they can ask to swap a size. The request is the same ReturnRequest an
 * account holder makes and waits in the same review queue: nothing is approved, booked or charged here.
 *
 * A guest may only ask for another size / colour of the product they bought; picking a different product stays an
 * account (or staff) action.
 */

/** The order, if the phone matches. A wrong phone and a missing order give the same answer, as on Track your order. */
async function ownOrder(orderNumber: string, phone: string) {
  const order = await prisma.order.findUnique({
    where: { orderNumber },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      customerId: true,
      customerPhone: true,
      deletedAt: true,
      items: { select: { id: true, variantId: true, productNameSnapshot: true, sizeSnapshot: true, colorSnapshot: true, returnedQuantity: true, restockedQuantity: true } },
      returnRequests: {
        orderBy: { createdAt: "desc" },
        select: { type: true, status: true, reason: true, adminNote: true, originalSizeSnapshot: true, originalColorSnapshot: true, requestedSizeSnapshot: true, requestedColorSnapshot: true, createdAt: true },
      },
    },
  });
  if (!order || order.deletedAt || order.customerPhone !== phone) throw AppError.notFound("Order not found");
  return order;
}

/** Each line's product with its live variants (a line whose variant or product is gone has no entry). */
async function siblingVariants(variantIds: string[]) {
  const own = await prisma.productVariant.findMany({ where: { id: { in: variantIds }, product: { deletedAt: null } }, select: { id: true, productId: true } });
  const all = await prisma.productVariant.findMany({
    where: { productId: { in: [...new Set(own.map((v) => v.productId))] }, isActive: true },
    select: { id: true, productId: true, size: true, color: true, stock: true },
    orderBy: [{ color: "asc" }, { createdAt: "asc" }],
  });
  const productOf = new Map(own.map((v) => [v.id, v.productId]));
  return (variantId: string) => {
    const productId = productOf.get(variantId);
    return productId ? all.filter((v) => v.productId === productId && v.id !== variantId) : [];
  };
}

export async function guestExchangeOptions(orderNumber: string, phone: string): Promise<GuestExchangeOptions> {
  const order = await ownOrder(orderNumber, phone);
  const latest = order.returnRequests[0] ?? null;
  const request = latest ? { ...latest, createdAt: latest.createdAt.toISOString() } : null;
  const blocked = order.returnRequests.some((r) => r.status === "PENDING" || r.status === "APPROVED") ? "REQUEST_OPEN" : order.status !== "DELIVERED" ? "NOT_DELIVERED" : null;
  if (blocked) return { orderNumber: order.orderNumber, eligible: false, blocked, request, items: [] };

  const optionsOf = await siblingVariants(order.items.map((i) => i.variantId));
  const items = order.items
    .filter((i) => i.returnedQuantity === 0 && i.restockedQuantity === 0)
    .map((i) => ({
      orderItemId: i.id,
      name: i.productNameSnapshot,
      size: i.sizeSnapshot,
      color: i.colorSnapshot,
      options: optionsOf(i.variantId).map((v) => ({ variantId: v.id, size: v.size, color: v.color, inStock: v.stock > 0 })),
    }))
    .filter((i) => i.options.length > 0);
  return { orderNumber: order.orderNumber, eligible: items.length > 0, blocked: null, request, items };
}

export async function createGuestExchangeRequest(input: GuestExchangeRequestInput) {
  const order = await ownOrder(input.orderNumber, input.phone);
  if (!order.customerId) throw AppError.badRequest("Please contact us to exchange this order");
  const item = order.items.find((i) => i.id === input.orderItemId);
  if (!item) throw AppError.badRequest("Select an item from this order to exchange");
  const optionsOf = await siblingVariants([item.variantId]);
  if (!optionsOf(item.variantId).some((v) => v.id === input.requestedVariantId)) {
    throw AppError.badRequest("Choose another size or colour of the same product");
  }
  return createReturnRequest(order.customerId, {
    orderId: order.id,
    type: "EXCHANGE",
    reason: input.reason,
    note: input.note ?? null,
    orderItemId: input.orderItemId,
    requestedVariantId: input.requestedVariantId,
  });
}
