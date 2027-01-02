import { describe, expect, it } from "vitest";
import tokens from "@clothing-brand/ui-tokens";
import { checkFit, cropToFit, imageSpec, productPhotoSpecFor, ratioLabel, specSummary } from "./image-specs";

describe("image specs", () => {
  it("names ratios the way people say them", () => {
    expect(ratioLabel([3, 1])).toBe("3:1");
    expect(ratioLabel([16, 10])).toBe("16:10");
    expect(ratioLabel([1920, 640])).toBe("3:1");
    expect(ratioLabel([1200, 630])).toBe("1.9:1");
  });

  it("states the exact size and where the picture shows", () => {
    expect(specSummary(imageSpec("bannerDesktop"))).toBe("1920 × 640 px (3:1, landscape) — the homepage hero on computers (1024px and wider)");
  });

  it("accepts a picture at the frame's shape, with a sliver of tolerance", () => {
    expect(checkFit(imageSpec("bannerDesktop"), 1920, 640)).toEqual({ kind: "ok" });
    expect(checkFit(imageSpec("categoryPortrait"), 1200, 1530)).toEqual({ kind: "ok" });
  });

  it("says which edges a wrong shape loses", () => {
    const wideInSquare = checkFit(imageSpec("bannerPhone"), 1920, 640);
    expect(wideInSquare.kind).toBe("shape");
    expect(wideInSquare.kind !== "ok" && wideInSquare.message).toContain("the left and right sides");
    const tallInWide = checkFit(imageSpec("categoryWide"), 1200, 1500);
    expect(tallInWide.kind !== "ok" && tallInWide.short).toBe("1200 × 1500 px — not 16:10 landscape, top and bottom cut off");
  });

  it("reports a too-small picture before its shape", () => {
    const small = checkFit(imageSpec("bannerDesktop"), 600, 600);
    expect(small.kind).toBe("small");
    expect(small.kind !== "ok" && small.message).toContain("at least 1440 px wide");
  });
});

describe("product photos", () => {
  it("asks for the shape the theme's product page really draws", () => {
    for (const id of Object.keys(tokens.themes)) {
      const css = { ...tokens.cssVariables, ...tokens.themes[id]!.cssVariables };
      const [w, h] = css["--product-photo-aspect"]!.split("/").map(Number);
      expect(productPhotoSpecFor(id).ratio, id).toEqual([w, h]);
    }
    expect(productPhotoSpecFor("default")).toMatchObject({ ratio: [5, 6], width: 1600, height: 1920 });
    expect(productPhotoSpecFor("tahafi")).toMatchObject({ ratio: [1, 1], width: 1600, height: 1600 });
  });

  it("cuts a photo close to the shape, evenly from both sides", () => {
    expect(cropToFit([5, 6], 1122, 1402)).toEqual({ x: 0, y: 28, width: 1122, height: 1346 }); // 4:5
    expect(cropToFit([5, 6], 3000, 4000)).toEqual({ x: 0, y: 200, width: 3000, height: 3600 }); // a phone's 3:4
    expect(cropToFit([1, 1], 1100, 1000)).toEqual({ x: 50, y: 0, width: 1000, height: 1000 });
  });

  it("leaves a photo alone when it already fits, or when cutting would lose part of the product", () => {
    expect(cropToFit([5, 6], 1600, 1920)).toBeNull();
    expect(cropToFit([5, 6], 1601, 1920)).toBeNull();
    expect(cropToFit([5, 6], 1080, 1080)).toBeNull(); // square: 17% of the width
    expect(cropToFit([1, 1], 1600, 1920)).toBeNull();
    expect(cropToFit([5, 6], 0, 0)).toBeNull();
  });

  it("says a whole-photo frame leaves empty strips, not that it cuts", () => {
    const square = checkFit(productPhotoSpecFor("default"), 1600, 1600);
    expect(square.kind !== "ok" && square.short).toBe("1600 × 1600 px — not 5:6 portrait, empty strips above and below");
    const cut = checkFit(productPhotoSpecFor("tahafi"), 1600, 1920);
    expect(cut.kind !== "ok" && cut.short).toContain("top and bottom cut off");
  });
});
