import { describe, expect, it } from "vitest";
import { supplierMessage } from "./stock-plan";

const lines = [
  { productName: "Haven Sleeveless Jacket – Black", size: "XL", color: "Black", unit: "pcs", owed: 3, qty: 9 },
  { productName: "Haven Sleeveless Jacket – Black", size: "L", color: "Black", unit: "pcs", owed: 0, qty: 3 },
  { productName: "Pure Mustard Oil", size: "1 L", color: "-", unit: "pcs", owed: 0, qty: 0 },
];

describe("supplierMessage", () => {
  it("Bangla: grouped by product, Bangla digits, the waiting lines starred, nothing with 0", () => {
    const m = supplierMessage(lines, "bn");
    expect(m).toContain("Haven Sleeveless Jacket – Black\n  • XL — ৯ পিস ★\n  • L — ৩ পিস");
    expect(m).toContain("মোট: ১২ পিস");
    expect(m).toContain("★ চিহ্ন");
    expect(m).not.toContain("Mustard");
  });
  it("English", () => {
    const m = supplierMessage(lines, "en");
    expect(m).toContain("  • XL — 9 pcs ★");
    expect(m).toContain("Total: 12 pcs");
  });
});
