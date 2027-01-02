import { describe, expect, it } from "vitest";
import { ATTRIBUTE_DATA_TYPE_LABELS, COMPLETENESS_CHECKS, EXAMPLE_FIT_PROFILE, SECTION_REGISTRY, SKU_TOKEN_HELP, fitProfileSchema, validateSkuPattern } from "@clothing-brand/shared";
import { wordFor } from "@/lib/ui-words";
import { BN } from "./bn";

const t = (phrase: string) => wordFor(BN, phrase);
const english = (phrases: string[]) => phrases.filter((phrase) => t(phrase) === phrase);

describe("setting the catalogue up, in Bangla", () => {
  it("has a word for every label the shared rules bring", () => {
    expect(english(Object.values(ATTRIBUTE_DATA_TYPE_LABELS))).toEqual([]);
    expect(english(COMPLETENESS_CHECKS.flatMap((c) => [c.label, c.hint]))).toEqual([]);
    expect(english(SKU_TOKEN_HELP.map((token) => token.meaning))).toEqual([]);
    expect(english(SECTION_REGISTRY.map((s) => s.label))).toEqual([]);
  });

  it("says what is wrong with an SKU pattern or a fit table", () => {
    const patterns = ["A".repeat(81), "{NOPE}", "a b-{SEQ}", "{PREFIX}"].map((p) => validateSkuPattern(p) ?? "");
    expect(new Set(patterns).size).toBe(4);
    expect(english(patterns)).toEqual([]);
    const [first] = EXAMPLE_FIT_PROFILE.bands;
    const wrong = [
      { ...EXAMPLE_FIT_PROFILE, bands: [{ ...first!, maxHeightIn: null }, { ...first!, maxHeightIn: null }] },
      { ...EXAMPLE_FIT_PROFILE, bands: [{ ...first!, maxHeightIn: 70 }, { ...first!, maxHeightIn: 60 }] },
      { ...EXAMPLE_FIT_PROFILE, chestMaxIn: [40] },
    ].flatMap((fit) => fitProfileSchema.safeParse(fit).error?.issues.map((i) => i.message) ?? []);
    expect(wrong.length).toBeGreaterThanOrEqual(3);
    expect(english(wrong)).toEqual([]);
  });

  it("puts a count, a name and an example into the sentence", () => {
    expect(t("3 steps. Shown to customers as a list, in this order.")).toContain("3টা ধাপ");
    expect(t("Any order with an item 40%+ off")).toContain("40%");
    expect(t("2 templates · 5 values")).toBe("2টা টেমপ্লেট · 5টা মান");
  });
});
