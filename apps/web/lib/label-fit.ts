/**
 * Shipping-label layout engine: one label design that fits any label size, never cutting text.
 *
 * Every size of the label is in `em` of one base unit (the body text size, in CSS px). For a given label cell, the
 * engine walks the detail levels below from richest to plainest and, at each, finds the biggest base unit at which the
 * whole label still fits its cell. The first level that fits at a comfortable size wins; if none does, the plainest
 * level wins at whatever size fits, and only if even the smallest legible size doesn't fit is the label flagged
 * `overflow` (the print page then asks for a bigger label size instead of printing a cut one).
 *
 * Name, phone, the full address, COD and the courier note are never dropped or shortened. The store's logo and the
 * courier QR are kept almost to the end too (the owner's call: a label without them doesn't look like the store's).
 * The levels give up, in order: one line per item (the products then run inline, still all named), the footer, some
 * of the QR's size, the names of all but the first products, a bare count instead of names, then the QR (with its
 * info table), the logo image (a wordmark instead), and last some of the barcode's height. The DOM measuring lives in
 * LabelCard; this module is the pure part (layout pick, size bounds, level ladder, search), unit-tested on its own.
 */

export type LabelLayout = "stack" | "wide";

export interface DetailLevel {
  /** Packing list: a number = one line per item, capped (the rest becomes "+N more items"); "inline" = every item in one
   * wrapped run ("2× Oud · 12ml, 1× Panjabi · XL") — the products still named, in far less height; "summary" = one
   * "N items · M pcs" line. */
  items: number | "inline" | "summary";
  footer: boolean;
  /** The courier's tracking QR (booked orders): full size, a smaller one, or none. */
  qr: "full" | "small" | "none";
  /** The ORDER / PARCEL / COURIER / DATE table beside the QR. Off → one compact "order · parcel" line instead. */
  infoTable: boolean;
  /** The store's logo image in the header. Off → the store name as a small wordmark. */
  logo: boolean;
  /** A shorter barcode (still well over a scanner's minimum bar height) — the very last thing given up. */
  slimBarcode: boolean;
}

/** Richest first. A label takes the first level that fits at a comfortable size. Every product named (one per line,
 * then all of them inline) comes first; then the QR shrinks before the product names are trimmed; the QR and the logo
 * go only once the products are already down to a count. */
const RICH = { footer: true, qr: "full", infoTable: true, logo: true, slimBarcode: false } as const;
const LEAN = { ...RICH, footer: false, qr: "small" } as const;
export const DETAIL_LEVELS: readonly DetailLevel[] = [
  { ...RICH, items: Number.POSITIVE_INFINITY },
  { ...RICH, items: "inline" },
  { ...RICH, items: "inline", footer: false },
  { ...LEAN, items: "inline" },
  { ...LEAN, items: 2 },
  { ...LEAN, items: 1 },
  { ...LEAN, items: "summary" },
  { ...LEAN, items: "summary", qr: "none", infoTable: false },
  { ...LEAN, items: "summary", qr: "none", infoTable: false, logo: false },
  { ...LEAN, items: "summary", qr: "none", infoTable: false, logo: false, slimBarcode: true },
];

/** CSS px per mm (96 dpi), the unit the capture renders in. */
export const PX_PER_MM = 96 / 25.4;

/**
 * The off-screen label is laid out (and measured) this many times its printed size, and captured at 1/this pixel
 * ratio, so the image's resolution is unchanged. The reason is glyph rounding: on screen the browser rounds each
 * glyph's advance to the pixel grid, and at a real label's 8-9px text that rounding adds up — Bangla, with several
 * glyphs per conjunct, most of all — while the high-resolution capture keeps the exact widths. Measured on a long
 * Bangla address: 6 lines on screen vs 5 in the image at 1×, still one line apart at 4×, line for line identical at
 * 8×. The fit must measure the layout that prints — a drift wastes space one way and cuts text the other.
 * Units elsewhere in this module stay in printed px.
 */
export const LABEL_RENDER_SCALE = 8;

/** Below this body size (≈ 4.1pt) Bangla conjuncts stop reading cleanly off a thermal head — the floor for any level. */
export const MIN_UNIT_PX = 5.5;

/** Portrait-ish cells stack like Steadfast's own label; landscape cells (80×50, A4-8up) put the address and the COD
 * side by side so the barcode keeps the full width. */
export function pickLayout(wMm: number, hMm: number): LabelLayout {
  return hMm / wMm >= 0.85 ? "stack" : "wide";
}

/** The 75×100 / 100×75 courier sticker (cell ≈ 71×96 either way): big enough for the large design in LabelCard — a
 * proper header, a solid-black COD block, a "Deliver to" block and an item table — instead of the small-sticker layout
 * blown up. Bounded on both sides so the 80×50, 3×3", 4×6" and every A4 cell keep the design the owner already prints. */
export function isLargeSticker(wMm: number, hMm: number): boolean {
  const short = Math.min(wMm, hMm);
  const long = Math.max(wMm, hMm);
  return short >= 68 && short <= 80 && long >= 88 && long <= 105;
}

/** The 3×3" square sticker (cell ≈ 72×72): its own two-column design in LabelCard — the delivery details beside a big,
 * reliably scannable QR, a full-width COD row and one line per product — instead of the tall stack squeezed into a
 * square. Bounded so no A4 cell, the 80×50 or the 75×100 ever take it. */
export function isSquareSticker(wMm: number, hMm: number): boolean {
  const short = Math.min(wMm, hMm);
  const long = Math.max(wMm, hMm);
  return short >= 60 && long <= 82 && long / short <= 1.12;
}

/** The square label's QR side in mm, quiet zone included. A Steadfast tracking link is 60 characters — a 33-module
 * version-4 QR, 41 modules with the quiet zone — so 22mm gives ≈ 0.54mm (4+ thermal dots) per module: it scans off a
 * phone or a gun even through a slightly soft print. The old stacked label gave it ≈ 13mm (2.5 dots), which didn't. */
export const SQUARE_QR_MM = 22;

export interface UnitBounds {
  /** Largest base unit worth trying — text bigger than this looks shouted, not designed. */
  max: number;
  /** A level that only fits below this is passed over for a plainer one at a bigger size. */
  comfortable: number;
  min: number;
}

/** Size bounds from the cell. The maximum follows the label's width (≈ 17 body-em across a stacked label, ≈ 24 across a
 * wide one) and is capped so an A4 full-page label doesn't print 40px body text. */
export function unitBounds(wMm: number, hMm: number): UnitBounds {
  const layout = pickLayout(wMm, hMm);
  const widthPx = wMm * PX_PER_MM;
  if (isLargeSticker(wMm, hMm)) {
    // The large design sets its own hierarchy (COD and name are 2-3× the body), so the body stays calm; a short order
    // no longer grows into shouted text — the spare room becomes whitespace instead.
    // Short orders grow into the spare room up to ≈ 12px body (measured on the print: a one-item 75×100 left a third
    // of the sticker blank at 10.7px); long orders still shrink to fit, as before.
    const max = Math.min(widthPx / (layout === "stack" ? 21.5 : 30), 12.5);
    return { max, comfortable: Math.min(max, 8), min: MIN_UNIT_PX };
  }
  if (isSquareSticker(wMm, hMm)) {
    // Calm body like the large design; the name, phone and COD carry the hierarchy at 1.4-2.3×.
    // comfortable 7: on a 3" square, every product named in a slightly smaller body beats a bare "6 items" count (owner:
    // staff must read the products); the name, phone and COD stay 1.4-2.3x the body.
    return { max: Math.min(widthPx / 22, 12.5), comfortable: 7, min: MIN_UNIT_PX };
  }
  const byWidth = layout === "stack" ? widthPx / 17 : Math.min(widthPx / 24, (hMm * PX_PER_MM) / 11);
  const max = Math.max(MIN_UNIT_PX, Math.min(byWidth, 20));
  return { max, comfortable: Math.min(max, 8.5), min: MIN_UNIT_PX };
}

/** Largest unit in [lo, hi] for which `fits` holds, assuming fit is monotonic (smaller text never fits worse).
 * Returns null when even `lo` doesn't fit. Precision ≈ 0.05px — finer than a thermal dot. */
export function searchUnit(fits: (unit: number) => boolean, lo: number, hi: number): number | null {
  if (fits(hi)) return hi;
  if (!fits(lo)) return null;
  let good = lo;
  let bad = hi;
  while (bad - good > 0.05) {
    const mid = (good + bad) / 2;
    if (fits(mid)) good = mid;
    else bad = mid;
  }
  return good;
}

export interface FitResult {
  level: number;
  unit: number;
  /** True when the label doesn't fit even at the plainest level and smallest size — it would print cut. */
  overflow: boolean;
}

/** Level decision, given the best unit each level managed (null = didn't fit at the minimum). Pure, so the choice
 * between "more detail, smaller" and "less detail, bigger" is testable without a DOM. */
export function chooseLevel(bestUnits: ReadonlyArray<number | null>, bounds: UnitBounds): FitResult {
  for (let level = 0; level < bestUnits.length; level++) {
    const unit = bestUnits[level];
    if (unit != null && unit >= bounds.comfortable - 0.01) return { level, unit, overflow: false };
  }
  const last = bestUnits.length - 1;
  const plainest = bestUnits[last];
  if (plainest != null) return { level: last, unit: plainest, overflow: false };
  return { level: last, unit: bounds.min, overflow: true };
}

/** What the print page reports per label: how hard the engine had to work. */
export type FitGrade = "full" | "shortened" | "overflow";

/** "full" = every item line, the QR and the info table made it; "shortened" = the label fit by giving some of that up. */
export function gradeFit(fit: FitResult, itemCount: number): FitGrade {
  if (fit.overflow) return "overflow";
  const level = DETAIL_LEVELS[fit.level]!;
  // Every product named (one per line, or all inline) counts as full; a capped list or a bare count does not.
  const allItems = level.items === "inline" || (typeof level.items === "number" && level.items >= itemCount);
  return allItems && level.qr !== "none" && level.infoTable ? "full" : "shortened";
}
