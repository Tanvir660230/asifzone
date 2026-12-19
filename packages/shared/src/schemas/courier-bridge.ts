import { z } from "zod";

/** Courier bridge (docs/COURIER_BRIDGE.md): the asks the Courier desk and the order page send. */

export const COURIER_COD_CHANGE_REASONS = ["PRICE_AGREED", "KEEPS_PART", "DELIVERY_CHARGE_ONLY", "PAID_IN_ADVANCE", "BOOKING_MISTAKE", "OTHER"] as const;
export type CourierCodChangeReason = (typeof COURIER_COD_CHANGE_REASONS)[number];

export const COURIER_COD_CHANGE_REASON_LABELS: Record<CourierCodChangeReason, string> = {
  PRICE_AGREED: "Price agreed with the customer",
  KEEPS_PART: "Customer keeps only part of the parcel",
  DELIVERY_CHARGE_ONLY: "Customer refuses — delivery charge only",
  PAID_IN_ADVANCE: "Customer paid part in advance",
  BOOKING_MISTAKE: "Booked with the wrong amount",
  OTHER: "Other",
};

export const courierCodChangeSchema = z
  .object({
    amount: z.coerce.number().min(0, "Can't be below zero").max(10_000_000),
    reason: z.enum(COURIER_COD_CHANGE_REASONS),
    note: z.string().trim().max(300).nullish(),
  })
  .refine((v) => v.reason !== "OTHER" || Boolean(v.note), { message: "Say why", path: ["note"] });
export type CourierCodChangeInput = z.infer<typeof courierCodChangeSchema>;

export const courierReturnRequestSchema = z.object({ reason: z.string().trim().min(3, "Say why it comes back").max(300) });

export const courierPickupSchema = z.object({
  quantity: z.coerce.number().int().min(1, "At least one parcel").max(2000),
  note: z.string().trim().max(300).nullish(),
});

export const courierPickupSettingsSchema = z.object({
  address: z.string().trim().min(5, "Write the full pickup address").max(400),
  phone: z
    .string()
    .trim()
    .regex(/^(\+?880)?0?1[3-9]\d{8}$/, "A Bangladeshi mobile number"),
  stationId: z.coerce.number().int().positive("Pick the police station"),
  stationName: z.string().trim().min(1).max(120),
  addressId: z.coerce.number().int().positive().nullish(),
});

export const courierHandoverResolveSchema = z.object({ note: z.string().trim().min(3, "Say what you found").max(500) });
