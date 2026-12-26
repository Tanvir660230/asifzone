import { describe, expect, it } from "vitest";
import { leadReviews } from "./review-order";

const r = (id: string, body = "", extra: { title?: string; images?: string[]; rating?: number } = {}) => ({ id, body, ...extra });
const ids = (list: { id: string }[]) => list.map((x) => x.id);

describe("leadReviews", () => {
  it("puts reviews with words or photos before bare ratings, keeping each group's order", () => {
    expect(ids(leadReviews([r("a"), r("b", "Nice"), r("c", "  "), r("d", "", { images: ["x.jpg"] }), r("e", "", { title: "Good" })], 10))).toEqual(["b", "d", "e", "a", "c"]);
  });
  it("does not move a low rating with words behind a high one", () => {
    expect(ids(leadReviews([r("low", "Too tight", { rating: 2 }), r("high", "Loved it", { rating: 5 })], 4))).toEqual(["low", "high"]);
  });
  it("stops at the limit", () => {
    expect(leadReviews([r("a", "1"), r("b", "2"), r("c", "3")], 2)).toHaveLength(2);
  });
});
