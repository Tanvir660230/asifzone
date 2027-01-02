import { describe, expect, it } from "vitest";
import { wordFor } from "./ui-words";

const W = { Save: "সেভ করুন", "Don't approve": "অনুমোদন নয়" };

describe("wordFor", () => {
  it("leaves everything alone without a language, and a phrase it doesn't know with one", () => {
    expect(wordFor(null, "Save")).toBe("Save");
    expect(wordFor(W, "Save 3 orders")).toBe("Save 3 orders");
    expect(wordFor(W, "constructor")).toBe("constructor");
  });
  it("knows a phrase whatever the spaces around it or the kind of apostrophe", () => {
    expect(wordFor(W, " Save ")).toBe(" সেভ করুন ");
    expect(wordFor(W, "Don’t approve")).toBe("অনুমোদন নয়");
  });
});
