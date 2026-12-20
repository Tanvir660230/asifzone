import { describe, expect, it } from "vitest";
import { wholeSearchesOnly } from "./popular-queries";

describe("wholeSearchesOnly", () => {
  it("drops what was typed on the way to a longer search", () => {
    expect(wholeSearchesOnly(["jacket", "bl", "bla", "li", "coff", "blac", "black", "coffee"])).toEqual(["jacket", "black", "coffee"]);
  });

  it("keeps a whole word that a longer search starts with", () => {
    expect(wholeSearchesOnly(["jacket", "jacket black", "black"])).toEqual(["jacket", "jacket black", "black"]);
  });

  it("drops one- and two-letter searches and repeats, keeping the order", () => {
    expect(wholeSearchesOnly(["xl", "Navy", "navy ", "ne", "olive"])).toEqual(["navy", "olive"]);
  });

  it("works for Bangla searches", () => {
    expect(wholeSearchesOnly(["জ্যা", "জ্যাকেট", "কালো জ্যাকেট"])).toEqual(["জ্যাকেট", "কালো জ্যাকেট"]);
  });
});
