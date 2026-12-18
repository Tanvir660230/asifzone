import type { ShippingLabelPrefs } from "@clothing-brand/shared";
import { LABEL_TEMPLATES, getTemplate, type LabelTemplateId } from "./label-templates";

/** Where this browser kept the label settings before they moved to the account (read once, then adopted). */
const LEGACY_STORAGE_KEY = "admin:print-labels:last-options";

export interface StoredPrintPrefs {
  templateId: LabelTemplateId;
  orientation: "portrait" | "landscape";
  marginMm: number;
  copies: number;
  /** Thermal sticker printer: pure black-and-white output at the head's resolution. */
  thermal: boolean;
  printerDpi: PrinterDpi;
  /** Printer nudge (see PrintOffset in label-pdf.ts). */
  offsetXmm: number;
  offsetYmm: number;
  /** Labels in packing order: one-item orders by product → colour → size, mixed orders last (lib/packing-order.ts). */
  packingOrder: boolean;
  /** A separator label in front of each packing group. */
  separators: boolean;
}

export type PrinterDpi = 203 | 300;
export const PRINTER_DPIS: readonly PrinterDpi[] = [203, 300];
export const MAX_OFFSET_MM = 5;

export function isLabelTemplateId(value: unknown): value is LabelTemplateId {
  return typeof value === "string" && LABEL_TEMPLATES.some((t) => t.id === value);
}

/** Checks stored label settings field by field: a template since removed, a hand-edited or an older-shaped value drops
 * that one field (the page's own default fills it) instead of discarding the whole record. */
export function validatePrintPrefs(raw: unknown): Partial<StoredPrintPrefs> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const parsed = raw as Record<string, unknown>;
  const prefs: Partial<StoredPrintPrefs> = {};
  if (isLabelTemplateId(parsed.templateId)) prefs.templateId = parsed.templateId;
  if (parsed.orientation === "portrait" || parsed.orientation === "landscape") prefs.orientation = parsed.orientation;
  if (typeof parsed.marginMm === "number" && Number.isFinite(parsed.marginMm) && parsed.marginMm >= 0 && parsed.marginMm <= 20) {
    prefs.marginMm = parsed.marginMm;
  }
  if (typeof parsed.copies === "number" && Number.isInteger(parsed.copies) && parsed.copies >= 1 && parsed.copies <= 20) {
    prefs.copies = parsed.copies;
  }
  if (typeof parsed.thermal === "boolean") prefs.thermal = parsed.thermal;
  if (typeof parsed.packingOrder === "boolean") prefs.packingOrder = parsed.packingOrder;
  if (typeof parsed.separators === "boolean") prefs.separators = parsed.separators;
  if (parsed.printerDpi === 203 || parsed.printerDpi === 300) prefs.printerDpi = parsed.printerDpi;
  for (const key of ["offsetXmm", "offsetYmm"] as const) {
    const v = parsed[key];
    if (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= MAX_OFFSET_MM) prefs[key] = v;
  }
  return prefs;
}

/** The page's options with stored settings applied: a template change brings that template's own margin and
 * orientation rules unless the stored settings say otherwise. */
export function applyPrintPrefs<T extends StoredPrintPrefs>(prev: T, stored: Partial<StoredPrintPrefs>): T {
  const templateId = stored.templateId ?? prev.templateId;
  const template = getTemplate(templateId);
  const templateChanged = templateId !== prev.templateId;
  return {
    ...prev,
    templateId,
    orientation: template.orientationSwappable ? (stored.orientation ?? (templateChanged ? "portrait" : prev.orientation)) : "portrait",
    marginMm: stored.marginMm ?? (templateChanged ? template.defaultMarginMm : prev.marginMm),
    copies: stored.copies ?? prev.copies,
    thermal: stored.thermal ?? prev.thermal,
    printerDpi: stored.printerDpi ?? prev.printerDpi,
    offsetXmm: stored.offsetXmm ?? prev.offsetXmm,
    offsetYmm: stored.offsetYmm ?? prev.offsetYmm,
    packingOrder: stored.packingOrder ?? prev.packingOrder,
    separators: stored.separators ?? prev.separators,
  };
}

/** The settings worth remembering from the page's options (which orders are loaded is not one of them). */
export function toShippingLabelPrefs(o: StoredPrintPrefs): ShippingLabelPrefs {
  return {
    templateId: o.templateId,
    orientation: o.orientation,
    marginMm: o.marginMm,
    copies: o.copies,
    thermal: o.thermal,
    printerDpi: o.printerDpi,
    offsetXmm: o.offsetXmm,
    offsetYmm: o.offsetYmm,
    packingOrder: o.packingOrder,
    separators: o.separators,
  };
}

/** One short line for a setup, e.g. "76 × 76 mm sticker · 203 DPI · 2 copies" or "A4, 6 per page · 1 copy". */
export function describeShippingLabelPrefs(raw: unknown): string {
  const p = validatePrintPrefs(raw);
  const parts: string[] = [];
  if (p.templateId) {
    const t = getTemplate(p.templateId);
    parts.push(t.kind === "sticker" ? `${Math.round(t.pageWmm)} × ${Math.round(t.pageHmm)} mm sticker` : `A4, ${t.columns * t.rows} per page`);
    if (t.kind === "sticker" && p.printerDpi) parts.push(`${p.printerDpi} DPI`);
    if (t.kind === "sticker" && (p.offsetXmm || p.offsetYmm)) parts.push("nudged");
  }
  if (p.packingOrder) parts.push(p.separators ? "packing order + separators" : "packing order");
  if (p.copies) parts.push(p.copies === 1 ? "1 copy" : `${p.copies} copies`);
  return parts.join(" · ") || "Default";
}

/** Label settings this browser kept before they followed the account. */
export function loadStoredPrintPrefs(): Partial<StoredPrintPrefs> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    return raw ? validatePrintPrefs(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

export function clearStoredPrintPrefs(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
}
