import { describe, expect, it } from "vitest";
import { variantImageUrl } from "./variant-image";

const images = [
  { id: "cover", url: "/cover.webp", sortOrder: 0 },
  { id: "black", url: "/black.webp", sortOrder: 1 },
  { id: "five", url: "/five.webp", sortOrder: 2 },
];
const own = (imageId: string) => ({ imageId, images: [{ imageId, sortOrder: 0 }] });

describe("variantImageUrl", () => {
  it("is the chosen size's photo", () => {
    const five = { size: "5 litre", color: "", ...own("five") };
    expect(variantImageUrl({ images, variants: [{ size: "1 litre", color: "", imageId: null }, five] }, five, "/cover.webp")).toBe("/five.webp");
  });

  it("is the colour's photo, also for a size of that colour without its own", () => {
    const blackL = { size: "L", color: "Black", imageId: null };
    const variants = [{ size: "M", color: "Black", ...own("black") }, blackL, { size: "M", color: "White", imageId: null }];
    expect(variantImageUrl({ images, variants }, blackL, "/cover.webp")).toBe("/black.webp");
  });

  it("falls back to the cover: no variant, no photo of its own, or a product loaded without photos", () => {
    const plain = { size: "M", color: "White", imageId: null };
    expect(variantImageUrl({ images, variants: [plain] }, plain, "/cover.webp")).toBe("/cover.webp");
    expect(variantImageUrl({ images, variants: [plain] }, undefined, "/cover.webp")).toBe("/cover.webp");
    expect(variantImageUrl({}, plain, "/given.webp")).toBe("/given.webp");
  });
});
