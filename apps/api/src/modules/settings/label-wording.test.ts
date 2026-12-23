import { describe, expect, it } from "vitest";
import { labelName, labelText, labelWordingSchema, readLabelWording, type LabelWording } from "@clothing-brand/shared";

const wording: LabelWording = {
  on: true,
  rules: [
    { find: "Jacket", show: "জ্যাকেট" },
    { find: "Full-Sleeve Jacket", show: "জ্যাকেট (ফুল হাতা)" },
    { find: "sleeveless jacket", show: "কটি (হাতা কাটা)" },
  ],
};

describe("label wording", () => {
  it("prints the shop's words in place of the whole product name, whatever the letter case", () => {
    expect(labelName("Haven Sleeveless Jacket – Coffee", wording)).toBe("কটি (হাতা কাটা)");
    expect(labelName("HAVEN FULL-SLEEVE JACKET – Black", wording)).toBe("জ্যাকেট (ফুল হাতা)");
  });

  it("lets the longer text win when two rules match", () => {
    expect(labelName("Haven Full-Sleeve Jacket – Dark Ash", wording)).toBe("জ্যাকেট (ফুল হাতা)");
    expect(labelName("Bomber Jacket", wording)).toBe("জ্যাকেট");
  });

  it("leaves a product no rule names, and every product while switched off, as it is", () => {
    expect(labelName("Premium Panjabi – White", wording)).toBe("Premium Panjabi – White");
    expect(labelName("Haven Sleeveless Jacket – Coffee", { ...wording, on: false })).toBe("Haven Sleeveless Jacket – Coffee");
  });

  it("rewords product names inside a courier note and keeps the rest of the sentence", () => {
    const note = "Exchange: take back the old Haven Sleeveless Jacket – Coffee XXL and collect ৳135.";
    expect(labelText(note, wording)).toBe("Exchange: take back the old Haven কটি (হাতা কাটা) – Coffee XXL and collect ৳135.");
    expect(labelText(note, { ...wording, on: false })).toBe(note);
  });

  it("treats rule text as plain text, never as a pattern", () => {
    const odd: LabelWording = { on: true, rules: [{ find: "T-Shirt (2 pcs).*", show: "টি-শার্ট" }] };
    expect(labelName("T-Shirt (2 pcs).* – Blue", odd)).toBe("টি-শার্ট");
    expect(labelName("T-Shirt (2 pcs) – Blue", odd)).toBe("T-Shirt (2 pcs) – Blue");
    expect(labelText("Send T-Shirt (2 pcs).* today", odd)).toBe("Send টি-শার্ট today");
  });

  it("reads a broken stored value as no wording, and refuses blank or oversized rules on save", () => {
    expect(readLabelWording(null)).toEqual({ on: false, rules: [] });
    expect(readLabelWording({ on: "yes", rules: "x" })).toEqual({ on: false, rules: [] });
    expect(labelWordingSchema.safeParse({ on: true, rules: [{ find: " ", show: "কটি" }] }).success).toBe(false);
    expect(labelWordingSchema.safeParse({ on: true, rules: Array.from({ length: 31 }, (_, i) => ({ find: `a${i}`, show: "b" })) }).success).toBe(false);
  });
});
