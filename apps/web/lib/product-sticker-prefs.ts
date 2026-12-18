import type { ProductStickerPrefs } from "@clothing-brand/shared";
import { STICKER_SIZES, type StickerSize } from "./product-sticker";
import type { StickerDpi } from "./sticker-layout";

/** Product sticker settings as the page uses them (docs/superpowers/plans/2026-12-11-print-settings-sync.md). */
export interface StickerSetup {
  size: StickerSize;
  dpi: StickerDpi;
  showPrice: boolean;
}

export const DEFAULT_STICKER_SETUP: StickerSetup = { size: "50x25", dpi: 203, showPrice: false };

/** Where this browser kept size and DPI before they followed the account. */
const LEGACY_SIZE_KEY = "product-label-size";
const LEGACY_DPI_KEY = "product-label-dpi";

const isSize = (v: unknown): v is StickerSize => typeof v === "string" && v in STICKER_SIZES;

/** Stored settings over the page's current ones, field by field (a sticker size since removed keeps the current size). */
export function applyStickerPrefs(prev: StickerSetup, raw: ProductStickerPrefs | null | undefined): StickerSetup {
  return {
    size: isSize(raw?.size) ? raw.size : prev.size,
    dpi: raw?.dpi === 203 || raw?.dpi === 300 ? raw.dpi : prev.dpi,
    showPrice: typeof raw?.showPrice === "boolean" ? raw.showPrice : prev.showPrice,
  };
}

/** e.g. "50 × 25 mm · 203 DPI · with price". */
export function describeStickerSetup(s: StickerSetup): string {
  return [STICKER_SIZES[s.size].label, `${s.dpi} DPI`, s.showPrice ? "with price" : "no price"].join(" · ");
}

export function loadLegacyStickerPrefs(): ProductStickerPrefs {
  if (typeof window === "undefined") return {};
  try {
    const size = window.localStorage.getItem(LEGACY_SIZE_KEY);
    const dpi = window.localStorage.getItem(LEGACY_DPI_KEY);
    const out: ProductStickerPrefs = {};
    if (isSize(size)) out.size = size;
    if (dpi === "203" || dpi === "300") out.dpi = Number(dpi) as 203 | 300;
    return out;
  } catch {
    return {};
  }
}

export function clearLegacyStickerPrefs(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LEGACY_SIZE_KEY);
    window.localStorage.removeItem(LEGACY_DPI_KEY);
  } catch {
    // Nothing to clear.
  }
}
