import { beforeAll, describe, expect, it } from "vitest";
import { setStoreConfig } from "@/lib/store-config";
import { formatRuleValue } from "./rule-words";

beforeAll(() => setStoreConfig({ currency: "BDT", timezone: "Asia/Dhaka" } as never));
const tags = new Map([["t1", "VIP"]]);

describe("a rule's change in plain words", () => {
  it("names conditions and steps as the editor does, and a tag by its name", () => {
    const text = formatRuleValue("conditions", { minTotal: 3000, payment: ["COD"], dhaka: "outside", customer: "new", risk: "medium", minPieces: 10, tagId: "t1" }, tags);
    expect(text.replace(/\u00a0/g, " ")).toMatch(/^total at least ৳ ?3,000(\.00)?, cash on delivery, outside Dhaka, first order, medium or high risk, 10 pieces or more, tagged VIP$/);
    expect(formatRuleValue("actions", [{ type: "tag", on: "order", tagId: "t1" }, { type: "hold", hours: 2 }, { type: "task", title: "Call" }], tags)).toBe("Tag: VIP · Hold: 2 h · Task: Call");
    expect(formatRuleValue("conditions", {}, tags)).toBe("No conditions");
    expect(formatRuleValue("conditions", { soldOut: true, minSold: 10 }, tags)).toBe("sold out, 10 or more sold in 30 days");
    expect(formatRuleValue("trigger", "STOCK_LOW", tags)).toBe("A product runs low");
    expect(formatRuleValue("trigger", "PAID", tags)).toBe("A customer pays");
    expect(formatRuleValue("conditions", { tagId: "gone" }, tags)).toBe("tagged (tag gone)");
  });
});
