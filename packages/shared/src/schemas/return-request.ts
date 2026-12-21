import { z } from "zod";
import { bdPhoneSchema, nullableString, paginationQuerySchema } from "./common";

export const returnRequestStatusEnum = z.enum(["PENDING", "APPROVED", "REJECTED"]);
export const returnRequestTypeEnum = z.enum(["RETURN", "EXCHANGE"]);

export const createReturnRequestSchema = z
  .object({
    orderId: z.string().cuid(),
    type: returnRequestTypeEnum.default("RETURN"),
    reason: z.string().min(1).max(200),
    note: nullableString(1000),
    // EXCHANGE only — which line item is being swapped, and the desired replacement variant
    // (same product, different size/color). Validated as required together only for EXCHANGE
    // below, since RETURN never sends either.
    orderItemId: z.string().cuid().optional(),
    requestedVariantId: z.string().cuid().optional(),
  })
  .refine((data) => data.type !== "EXCHANGE" || (data.orderItemId && data.requestedVariantId), {
    message: "Select the item and the size/color you'd like to exchange it for",
    path: ["requestedVariantId"],
  });

/** What the customer gets back for an approved return / exchange downgrade: store credit (store-use only), a refund
 * owed (REQUESTED, paid out by staff), or nothing recorded now. Omitted = the default for the request type
 * (docs/ORDER_ADJUSTMENTS.md §8–9). */
export const returnCompensationEnum = z.enum(["STORE_CREDIT", "REFUND", "NONE"]);

export const reviewReturnRequestSchema = z
  .object({
    status: z.enum(["APPROVED", "REJECTED"]),
    adminNote: nullableString(1000),
    compensation: returnCompensationEnum.optional(),
    /** Approving a RETURN: units that came back unsellable, per order line — written off instead of restocked. */
    damaged: z
      .array(z.object({ orderItemId: z.string().cuid(), quantity: z.number().int().min(1).max(10000) }))
      .max(100)
      .optional(),
  })
  // DR-8: a rejection says why — the customer sees this note on their order.
  .superRefine((value, ctx) => {
    if (value.status === "REJECTED" && (value.adminNote ?? "").trim().length < 3) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["adminNote"], message: "Tell the customer why the request is rejected" });
    }
  });

export const returnRequestListQuerySchema = paginationQuerySchema.extend({
  status: returnRequestStatusEnum.optional(),
});

/** Exchange request without an account (the order page a shopper reaches from Track your order): the order number and
 * the phone on the order prove it is theirs — the same check as tracking. */
export const guestExchangeLookupSchema = z.object({
  orderNumber: z.string().trim().min(1).max(64),
  phone: bdPhoneSchema(),
});

export const guestExchangeRequestSchema = guestExchangeLookupSchema.extend({
  reason: z.string().trim().min(1).max(200),
  note: nullableString(1000),
  orderItemId: z.string().cuid(),
  requestedVariantId: z.string().cuid(),
});

export type GuestExchangeLookupInput = z.infer<typeof guestExchangeLookupSchema>;
export type GuestExchangeRequestInput = z.infer<typeof guestExchangeRequestSchema>;
/** What the order page needs to offer an exchange: can one be asked for, the request already made (if any), and each
 * line's other sizes / colours. */
export type GuestExchangeOptions = {
  orderNumber: string;
  eligible: boolean;
  /** Why not: the parcel has not been delivered yet, or a request is already open or approved. */
  blocked: "NOT_DELIVERED" | "REQUEST_OPEN" | null;
  request: { type: "RETURN" | "EXCHANGE"; status: "PENDING" | "APPROVED" | "REJECTED"; reason: string; adminNote: string | null; originalSizeSnapshot: string | null; originalColorSnapshot: string | null; requestedSizeSnapshot: string | null; requestedColorSnapshot: string | null; createdAt: string } | null;
  items: Array<{ orderItemId: string; name: string; size: string; color: string; options: Array<{ variantId: string; size: string; color: string; inStock: boolean }> }>;
};

export type CreateReturnRequestInput = z.infer<typeof createReturnRequestSchema>;
export type ReturnCompensation = z.infer<typeof returnCompensationEnum>;
export type ReviewReturnRequestInput = z.infer<typeof reviewReturnRequestSchema>;
export type ReturnRequestListQuery = z.infer<typeof returnRequestListQuerySchema>;
export type ReturnRequestStatus = z.infer<typeof returnRequestStatusEnum>;
export type ReturnRequestType = z.infer<typeof returnRequestTypeEnum>;
