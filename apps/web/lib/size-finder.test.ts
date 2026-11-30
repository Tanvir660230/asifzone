import { describe, expect, it } from "vitest";
import { EXAMPLE_FIT_PROFILE, fitProfileSchema, profileAsksBelly, recommendSize, type FitInput } from "@clothing-brand/shared";

const ft = (feet: number, inches: number) => feet * 12 + inches;
const size = (input: FitInput) => {
  const r = recommendSize(EXAMPLE_FIT_PROFILE, input);
  return r.status === "ok" ? r.size : r.status;
};

describe("find my size: the example jacket profile (tuned on Tahafi's returns, 2026-11-30)", () => {
  it.each([
    [5, 2, 48, "M"], [5, 3, 55, "M"], [5, 3, 58, "L"], [5, 3, 68, "L"], [5, 4, 68, "L"], [5, 5, 52, "L"],
    [5, 3, 78, "XL"], [5, 5, 80, "XL"], [5, 7, 82, "XL"], [5, 9, 80, "XL"], [5, 8, 60, "XL"], [5, 8, 50, "L"], [5, 10, 64, "XL"],
    [5, 8, 85, "XXL"], [5, 5, 88, "XXL"], [5, 11, 80, "XXL"], [6, 0, 95, "XXL"], [6, 2, 70, "XXL"],
    [5, 6, 100, "XXXL"], [6, 0, 102, "XXXL"],
  ])("%d'%d\" %d kg → %s", (f, i, kg, expected) => expect(size({ heightIn: ft(f, i), weightKg: kg })).toBe(expected));

  // Real Tahafi orders that came back for a bigger size: the table now names that bigger size.
  it.each([
    [5, 5, 70, "XL"], // L came back twice
    [5, 5, 73, "XL"], // the finder said L (old table)
    [5, 8, 81, "XXL"], // full sleeve XL came back
    [5, 8, 89, "XXXL"], // XXL came back
  ])("returned: %d'%d\" %d kg now gets %s", (f, i, kg, expected) => expect(size({ heightIn: ft(f, i), weightKg: kg })).toBe(expected));

  it("past the largest size, or implausible numbers, is not guessed", () => {
    expect(size({ heightIn: ft(5, 8), weightKg: 110 })).toBe("too-large");
    expect(size({ heightIn: ft(5, 8), weightKg: 80, chestIn: 46 })).toBe("too-large");
    expect(recommendSize(EXAMPLE_FIT_PROFILE, { heightIn: 30, weightKg: 70 })).toEqual({ status: "invalid", field: "height" });
    expect(recommendSize(EXAMPLE_FIT_PROFILE, { heightIn: 68, weightKg: 7 })).toEqual({ status: "invalid", field: "weight" });
  });

  it("a bigger body chest wins over the table", () => {
    expect(recommendSize(EXAMPLE_FIT_PROFILE, { heightIn: ft(5, 7), weightKg: 65, chestIn: 39 })).toMatchObject({ size: "XL", source: "chest" });
  });

  it("runs small: the size worn elsewhere counts one up", () => {
    expect(recommendSize(EXAMPLE_FIT_PROFILE, { heightIn: ft(5, 6), weightKg: 65, usualSize: "XL" })).toMatchObject({ size: "XXL", source: "usual" });
    expect(size({ heightIn: ft(5, 6), weightKg: 65, usualSize: "S" })).toBe("L");
    expect(size({ heightIn: ft(5, 6), weightKg: 65, usualSize: "XXXL" })).toBe("too-large");
  });

  it("near the top of a size names the next one; a panjabi underneath or a fuller stomach takes it", () => {
    expect(recommendSize(EXAMPLE_FIT_PROFILE, { heightIn: ft(5, 4), weightKg: 68 })).toMatchObject({ size: "L", alternative: { size: "XL", kind: "looser" } });
    expect(recommendSize(EXAMPLE_FIT_PROFILE, { heightIn: ft(5, 4), weightKg: 68, overLayer: true })).toMatchObject({ size: "XL", upForLayer: true, upForBelly: false, alternative: null });
    expect(recommendSize(EXAMPLE_FIT_PROFILE, { heightIn: ft(5, 4), weightKg: 68, fullerBelly: true })).toMatchObject({ size: "XL", upForLayer: false, upForBelly: true, alternative: null });
    // Mid-size, the stomach answer changes nothing.
    expect(recommendSize(EXAMPLE_FIT_PROFILE, { heightIn: ft(5, 4), weightKg: 60, fullerBelly: true })).toMatchObject({ size: "L", upForBelly: false, alternative: null });
  });

  it("never offers a smaller size as a snug fit (nobody kept one a size down)", () => {
    for (const kg of [79, 85, 89, 91, 96, 100]) {
      const r = recommendSize(EXAMPLE_FIT_PROFILE, { heightIn: ft(5, 8), weightKg: kg });
      expect(r.status === "ok" && r.alternative?.kind).not.toBe("snug");
    }
  });

  it("asks about the stomach only where the answer can change the size", () => {
    expect(profileAsksBelly(EXAMPLE_FIT_PROFILE)).toBe(true);
    expect(profileAsksBelly({ ...EXAMPLE_FIT_PROFILE, hints: [] })).toBe(false);
  });
});

describe("fit profile validation", () => {
  it("accepts the example and rejects a table that does not match its sizes", () => {
    expect(fitProfileSchema.safeParse(EXAMPLE_FIT_PROFILE).success).toBe(true);
    const bad = { ...EXAMPLE_FIT_PROFILE, bands: [{ maxHeightIn: null, maxKg: [60, 70] }] };
    expect(fitProfileSchema.safeParse(bad).success).toBe(false);
    const unordered = { ...EXAMPLE_FIT_PROFILE, bands: [{ maxHeightIn: null, maxKg: [70, 60, 80, 90, 100] }] };
    expect(fitProfileSchema.safeParse(unordered).success).toBe(false);
  });
});
