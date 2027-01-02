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

describe("wordFor with numbers in the sentence", () => {
  const N = { "{n} on orders": "অর্ডারে {n}টা", "Selling {n} a day over {n2} days": "{n2} দিনে গড়ে দিনে {n}টা বিক্রি", "Last counted {n}": "শেষ গোনা {n}", "{n} at cost": "কেনা দামে {n}", "24 hours": "পুরো একদিন", "Nothing to pay": "দেওয়ার কিছু নেই" };
  it("puts the sentence's own numbers, money and dates where the other language wants them", () => {
    expect(wordFor(N, "1,204 on orders")).toBe("অর্ডারে 1,204টা");
    expect(wordFor(N, "Selling 3.5 a day over 30 days")).toBe("30 দিনে গড়ে দিনে 3.5টা বিক্রি");
    expect(wordFor(N, "Last counted 2 Jan 2027")).toBe("শেষ গোনা 2 Jan 2027");
    expect(wordFor(N, " ৳12,500 at cost ")).toBe(" কেনা দামে ৳12,500 ");
  });
  it("prefers the exact sentence, and leaves one it doesn't know as it was", () => {
    expect(wordFor(N, "24 hours")).toBe("পুরো একদিন");
    expect(wordFor(N, "3 waiting")).toBe("3 waiting");
  });
  it("reads a line of separate facts one by one", () => {
    expect(wordFor(N, "Last counted 2 Jan · 5 on orders · YG Fashion")).toBe("শেষ গোনা 2 Jan · অর্ডারে 5টা · YG Fashion");
    expect(wordFor(N, "Black · M")).toBe("Black · M");
  });
});
