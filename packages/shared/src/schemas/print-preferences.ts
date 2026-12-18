import { z } from "zod";

/**
 * Print settings that follow the person who prints (docs/superpowers/plans/2026-12-11-print-settings-sync.md).
 * Each print page ("surface") has its own settings. They are kept per admin and per device, with the shop's default
 * beside them; a page opens with this device's last settings, else this admin's last anywhere, else the shop default.
 * Every field is optional and checked on its own: one bad field falls back alone instead of discarding the rest.
 */

export const PRINT_SURFACES = ["shipping-labels", "product-stickers", "pick-list"] as const;
export type PrintSurface = (typeof PRINT_SURFACES)[number];

/** How far a print may be nudged on the paper, in mm, either way. */
export const PRINT_MAX_OFFSET_MM = 5;
/** Last setups kept per admin and page, newest first. */
export const PRINT_RECENT_LIMIT = 3;
/** Devices remembered per admin and page; the one used longest ago is dropped first. */
export const PRINT_DEVICE_LIMIT = 10;

const dpi = z.union([z.literal(203), z.literal(300)]);
const offset = z.number().finite().min(-PRINT_MAX_OFFSET_MM).max(PRINT_MAX_OFFSET_MM);

const shippingLabelFields = {
  templateId: z.string().min(1).max(40),
  orientation: z.enum(["portrait", "landscape"]),
  marginMm: z.number().finite().min(0).max(20),
  copies: z.number().int().min(1).max(20),
  thermal: z.boolean(),
  printerDpi: dpi,
  offsetXmm: offset,
  offsetYmm: offset,
  packingOrder: z.boolean(),
  separators: z.boolean(),
};
const productStickerFields = {
  size: z.string().min(1).max(20),
  dpi,
  showPrice: z.boolean(),
};
const pickListFields = {
  target: z.enum(["pick", "sheets", "both"]),
};

export const shippingLabelPrefsSchema = z.object(shippingLabelFields).partial();
export const productStickerPrefsSchema = z.object(productStickerFields).partial();
export const pickListPrefsSchema = z.object(pickListFields).partial();

export type ShippingLabelPrefs = z.infer<typeof shippingLabelPrefsSchema>;
export type ProductStickerPrefs = z.infer<typeof productStickerPrefsSchema>;
export type PickListPrefs = z.infer<typeof pickListPrefsSchema>;

export interface PrintPrefsBySurface {
  "shipping-labels": ShippingLabelPrefs;
  "product-stickers": ProductStickerPrefs;
  "pick-list": PickListPrefs;
}
export type PrintPrefs<S extends PrintSurface = PrintSurface> = PrintPrefsBySurface[S];

const FIELDS: Record<PrintSurface, Record<string, z.ZodTypeAny>> = {
  "shipping-labels": shippingLabelFields,
  "product-stickers": productStickerFields,
  "pick-list": pickListFields,
};

export function isPrintSurface(value: unknown): value is PrintSurface {
  return typeof value === "string" && (PRINT_SURFACES as readonly string[]).includes(value);
}

/** Keeps only the fields of `raw` that are valid for this page; anything else (unknown, out of range) is dropped. */
export function sanitizePrintPrefs<S extends PrintSurface>(surface: S, raw: unknown): PrintPrefs<S> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {} as PrintPrefs<S>;
  const out: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(FIELDS[surface])) {
    const parsed = schema.safeParse((raw as Record<string, unknown>)[key]);
    if (parsed.success && parsed.data !== undefined) out[key] = parsed.data;
  }
  return out as PrintPrefs<S>;
}

/** A device's key: a random id the browser keeps for itself (not a fingerprint). */
export const printDeviceKeySchema = z.string().regex(/^[a-z0-9-]{8,40}$/, "Invalid device key");

export const printPrefsParamsSchema = z.object({ surface: z.enum(PRINT_SURFACES) });
export const printPrefsQuerySchema = z.object({ device: printDeviceKeySchema.optional() });
/** Saving: the page sends everything it has; the server keeps only the valid fields for that page. */
export const savePrintPrefsSchema = z.object({ device: printDeviceKeySchema, prefs: z.record(z.unknown()) });
export const usedPrintPrefsSchema = z.object({ prefs: z.record(z.unknown()) });
export const storePrintDefaultSchema = z.object({ prefs: z.record(z.unknown()) });

export type PrintPrefsSource = "device" | "account" | "store" | "none";

export interface PrintPrefsView<S extends PrintSurface = PrintSurface> {
  /** What the page should open with. */
  prefs: PrintPrefs<S>;
  source: PrintPrefsSource;
  /** This admin's last setups that were actually printed with, newest first (at most PRINT_RECENT_LIMIT). */
  recent: Array<PrintPrefs<S>>;
  /** The shop's default for this page, or null when none is set. */
  storeDefault: PrintPrefs<S> | null;
}
