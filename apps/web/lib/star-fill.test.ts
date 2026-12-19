import { describe, expect, it } from "vitest";
import { starFillWidth } from "./star-fill";

// At size 12 the 2px gap is 4 units, so each star starts 28 units after the last; a star is 24 wide.
const STEP = 28;

describe("starFillWidth", () => {
  it("covers whole stars and the share of the next one", () => {
    expect(starFillWidth(0, STEP)).toBe(0);
    expect(starFillWidth(1, STEP)).toBe(28);
    expect(starFillWidth(3.5, STEP)).toBe(3 * 28 + 12);
    expect(starFillWidth(4.625, STEP)).toBe(4 * 28 + 15);
  });

  it("stops at the end of the fifth star and never goes below nothing", () => {
    expect(starFillWidth(5, STEP)).toBe(4 * 28 + 24);
    expect(starFillWidth(7, STEP)).toBe(4 * 28 + 24);
    expect(starFillWidth(-1, STEP)).toBe(0);
    expect(starFillWidth(Number.NaN, STEP)).toBe(0);
  });
});
