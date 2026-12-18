import { describe, expect, it } from "vitest";
import { applyPrintPrefs, describeShippingLabelPrefs, toShippingLabelPrefs, validatePrintPrefs, type StoredPrintPrefs } from "./label-print-prefs";
import { getTemplate } from "./label-templates";
import { applyStickerPrefs, DEFAULT_STICKER_SETUP, describeStickerSetup } from "./product-sticker-prefs";

const base: StoredPrintPrefs & { selectedOrderIds: Set<string> } = {
  templateId: "a4-6up",
  orientation: "portrait",
  marginMm: getTemplate("a4-6up").defaultMarginMm,
  copies: 1,
  thermal: true,
  printerDpi: 203,
  offsetXmm: 0,
  offsetYmm: 0,
  packingOrder: false,
  separators: true,
  selectedOrderIds: new Set(["o1"]),
};

describe("shipping label settings", () => {
  it("a template that no longer exists keeps the page's template; the other fields still apply", () => {
    const next = applyPrintPrefs(base, validatePrintPrefs({ templateId: "sticker-999x1", copies: 3, offsetXmm: 2 }));
    expect(next).toMatchObject({ templateId: "a4-6up", copies: 3, offsetXmm: 2 });
    expect(next.selectedOrderIds).toBe(base.selectedOrderIds);
  });

  it("a sticker template brings its own margin and portrait unless the stored settings give them", () => {
    const next = applyPrintPrefs({ ...base, orientation: "landscape" }, { templateId: "sticker-76x76" });
    expect(next).toMatchObject({ templateId: "sticker-76x76", orientation: "portrait", marginMm: getTemplate("sticker-76x76").defaultMarginMm });
    expect(applyPrintPrefs(base, { templateId: "sticker-76x76", marginMm: 2 }).marginMm).toBe(2);
  });

  it("keeps only printer settings, never the loaded orders", () => {
    expect(toShippingLabelPrefs(base)).not.toHaveProperty("selectedOrderIds");
  });

  it("describes a setup in one line", () => {
    expect(describeShippingLabelPrefs({ templateId: "sticker-76x76", printerDpi: 203, copies: 2 })).toBe("76 × 76 mm sticker · 203 DPI · 2 copies");
    expect(describeShippingLabelPrefs({ templateId: "a4-6up", copies: 1, printerDpi: 300 })).toBe("A4, 6 per page · 1 copy");
    expect(describeShippingLabelPrefs({ templateId: "sticker-80x50", offsetXmm: -1.5 })).toBe("80 × 50 mm sticker · nudged");
    expect(describeShippingLabelPrefs({})).toBe("Default");
  });
});

describe("product sticker settings", () => {
  it("applies valid fields and ignores a size that no longer exists", () => {
    expect(applyStickerPrefs(DEFAULT_STICKER_SETUP, { size: "99x99", dpi: 300, showPrice: true })).toEqual({ size: "50x25", dpi: 300, showPrice: true });
    expect(applyStickerPrefs(DEFAULT_STICKER_SETUP, null)).toEqual(DEFAULT_STICKER_SETUP);
    expect(describeStickerSetup({ size: "38x25", dpi: 203, showPrice: true })).toBe("38 × 25 mm · 203 DPI · with price");
  });
});
