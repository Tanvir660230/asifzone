import { describe, expect, it } from "vitest";
import { PAPER_DEFAULTS, changedPaperDesigns, paperDesignSchema, readPaperDesigns } from "@clothing-brand/shared";

describe("how the papers look", () => {
  it("is the built-in look until something is saved, and when what is saved can't be read", () => {
    for (const raw of [undefined, null, {}, "x", { invoice: { size: "A3" } }]) expect(readPaperDesigns(raw)).toEqual(PAPER_DEFAULTS);
  });

  it("puts what was saved over the built-in look, one paper at a time", () => {
    const now = readPaperDesigns({ invoice: { logo: true, note: "Thank you" } });
    expect(now.invoice).toEqual({ ...PAPER_DEFAULTS.invoice, logo: true, note: "Thank you" });
    expect(now.voucher).toEqual(PAPER_DEFAULTS.voucher);
  });

  it("stores only what differs, so a built-in look can improve later", () => {
    expect(changedPaperDesigns(PAPER_DEFAULTS)).toBeNull();
    expect(changedPaperDesigns({ ...PAPER_DEFAULTS, payslip: { ...PAPER_DEFAULTS.payslip, signatures: true, note: "  " } })).toEqual({ payslip: { signatures: true } });
  });

  it("gives a payment receipt its own look, like the other papers", () => {
    const now = readPaperDesigns({ receipt: { size: "80mm" } });
    expect(now.receipt).toEqual({ ...PAPER_DEFAULTS.receipt, size: "80mm" });
    expect(changedPaperDesigns(now)).toEqual({ receipt: { size: "80mm" } });
  });

  it("refuses a size no printer page offers and a note too long for the foot", () => {
    expect(paperDesignSchema.safeParse({ invoice: { size: "A5" } }).success).toBe(false);
    expect(paperDesignSchema.safeParse({ invoice: { note: "x".repeat(401) } }).success).toBe(false);
  });
});
