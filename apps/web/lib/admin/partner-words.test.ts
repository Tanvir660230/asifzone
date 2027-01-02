import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { sentenceFor, wordFor } from "@/lib/ui-words";
import { BN } from "./bn";

const t = (phrase: string) => wordFor(BN, phrase);

describe("owner, partners and starting the books in Bangla", () => {
  // The API names these (apps/api/src/domain/finance/finance-center.service.ts); the page shows them as they come.
  it("has a word for everything the owner's summary says is missing", () => {
    const source = readFileSync(resolve(__dirname, "../../../api/src/domain/finance/finance-center.service.ts"), "utf8");
    const texts = [...source.matchAll(/\b(?:title|detail): "([^"]+)"/g)].map((m) => m[1]!);
    expect(texts.length).toBeGreaterThan(8);
    expect(texts.filter((text) => t(text) === text)).toEqual([]);
  });

  it("keeps a link in the middle of its sentence", () => {
    const link = { link: true };
    expect(sentenceFor(BN, ["No suppliers yet — ", link, ", then come back."])).toEqual(["এখনো সাপ্লায়ার নেই — ", link, ", তারপর এখানে আসুন।"]);
  });

  it("puts every figure of a sentence in its place", () => {
    expect(t("Profit $1,200 × 20% = $240")).toBe("লাভ $1,200 × 20% = $240");
    expect(t("12 variants have no cost. Their 40 units will be held {a} — never at zero — until a receipt gives them a cost.")).toContain("12টা সাইজ-রঙের");
  });
});
