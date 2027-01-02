import { describe, expect, it } from "vitest";
import { applyOwnTagsSchema, mergeOwnTags, offeredOwnTags, OWN_TAGS_MAX, type OwnTag } from "@clothing-brand/shared";

const tag = (id: string, name: string, more: Partial<OwnTag> = {}): OwnTag => ({ id: `own_${id}`, name, colour: "grey", usedOn: "both", hidden: false, ...more });

describe("the store's own tags", () => {
  it("keeps a tag the edit left out, switched off", () => {
    const gift = tag("gift01", "Gift");
    expect(mergeOwnTags([gift], [tag("vip001", "  VIP   buyer ")])).toEqual({ tags: [tag("vip001", "VIP buyer"), { ...gift, hidden: true }] });
  });

  it("refuses two tags that read the same, and points at one that is switched off", () => {
    expect(mergeOwnTags([], [tag("aaaaaa", "VIP"), tag("bbbbbb", "vip ")])).toEqual({ problem: '"vip" is in the list twice' });
    const off = mergeOwnTags([tag("aaaaaa", "VIP", { hidden: true })], [tag("bbbbbb", "Vip")]);
    expect(off).toHaveProperty("problem", expect.stringContaining("switched off"));
    expect(mergeOwnTags([], [tag("aaaaaa", "One"), tag("aaaaaa", "Two")])).toHaveProperty("problem");
    expect(mergeOwnTags([], Array.from({ length: OWN_TAGS_MAX + 1 }, (_, i) => tag(`n${10000 + i}`, `Tag ${i}`)))).toHaveProperty("problem");
  });

  it("offers a tag only where it is used, and never a hidden one", () => {
    const all = [tag("aaaaaa", "Gift", { usedOn: "orders" }), tag("bbbbbb", "VIP", { usedOn: "customers" }), tag("cccccc", "Both"), tag("dddddd", "Old", { hidden: true })];
    expect(offeredOwnTags(all, "orders").map((t) => t.name)).toEqual(["Gift", "Both"]);
    expect(offeredOwnTags(all, "customers").map((t) => t.name)).toEqual(["VIP", "Both"]);
  });

  it("needs something to change, and not both ways at once", () => {
    expect(applyOwnTagsSchema.safeParse({ ids: ["a"] }).success).toBe(false);
    expect(applyOwnTagsSchema.safeParse({ ids: ["a"], add: ["own_aaaaaa"], remove: ["own_aaaaaa"] }).success).toBe(false);
    expect(applyOwnTagsSchema.safeParse({ ids: ["a"], add: ["own_aaaaaa"] }).success).toBe(true);
  });
});
