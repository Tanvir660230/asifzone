import { describe, expect, it } from "vitest";
import { listWords, partsFor, sentenceFor, wordFor } from "./ui-words";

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
  const N = { "{n} on orders": "অর্ডারে {n}টা", "Selling {n} a day over {n2} days": "{n2} দিনে গড়ে দিনে {n}টা বিক্রি", "Last counted {n}": "শেষ গোনা {n}", "{n} at cost": "কেনা দামে {n}", "{n} so far": "{n}, এ পর্যন্ত", "24 hours": "পুরো একদিন", "Nothing to pay": "দেওয়ার কিছু নেই" };
  it("puts the sentence's own numbers, money and dates where the other language wants them", () => {
    expect(wordFor(N, "1,204 on orders")).toBe("অর্ডারে 1,204টা");
    expect(wordFor(N, "Selling 3.5 a day over 30 days")).toBe("30 দিনে গড়ে দিনে 3.5টা বিক্রি");
    expect(wordFor(N, "Last counted 2 Jan 2027")).toBe("শেষ গোনা 2 Jan 2027");
    expect(wordFor(N, " ৳12,500 at cost ")).toBe(" কেনা দামে ৳12,500 ");
    expect(wordFor(N, "-৳17,670 at cost")).toBe("কেনা দামে -৳17,670");
    expect(wordFor(N, "January 2027 so far")).toBe("January 2027, এ পর্যন্ত");
  });
  it("takes a currency sign on its own in brackets, as a money field's label writes it", () => {
    expect(wordFor({ "Delivery fee ({n})": "ডেলিভারি চার্জ ({n})" }, "Delivery fee (৳)")).toBe("ডেলিভারি চার্জ (৳)");
  });
  it("reads a list of fixed phrases one by one, and leaves an amount with a comma in it whole", () => {
    const L = { "outside Dhaka": "ঢাকার বাইরে", "{n} or more": "{n} বা বেশি" };
    expect(listWords((p) => wordFor(L, p), "৳3,000 or more, outside Dhaka, tagged VIP")).toBe("৳3,000 বা বেশি, ঢাকার বাইরে, tagged VIP");
  });
  it("prefers the exact sentence, and leaves one it doesn't know as it was", () => {
    expect(wordFor(N, "24 hours")).toBe("পুরো একদিন");
    expect(wordFor(N, "3 waiting")).toBe("3 waiting");
  });
  it("reads a line of separate facts one by one", () => {
    expect(wordFor(N, "Last counted 2 Jan · 5 on orders · YG Fashion")).toBe("শেষ গোনা 2 Jan · অর্ডারে 5টা · YG Fashion");
    expect(wordFor(N, "Nothing to pay › YG Fashion")).toBe("দেওয়ার কিছু নেই › YG Fashion");
    expect(wordFor(N, "Black · M")).toBe("Black · M");
  });
});

describe("sentenceFor", () => {
  const S = { "loss from {a} in sales": "{a} বিক্রি থেকে লোকসান", "{n} spent, see {a} and {b}": "খরচ {n}, দেখুন {b} আর {a}" };
  const bold = { bold: 1 };
  const link = { link: 1 };
  it("puts a bold figure or a link where the other language wants it", () => {
    expect(sentenceFor(S, ["loss", " from ", bold, " in sales"])).toEqual([bold, " বিক্রি থেকে লোকসান"]);
    expect(sentenceFor(S, ["৳500 spent, see ", link, " and ", bold])).toEqual(["খরচ ৳500, দেখুন ", bold, " আর ", link]);
  });
  it("keeps the spaces at the ends, and knows nothing about other sentences", () => {
    expect(sentenceFor(S, [" loss from ", bold, " in sales "])).toEqual([" ", bold, " বিক্রি থেকে লোকসান "]);
    expect(sentenceFor(S, ["profit from ", bold])).toBeNull();
    expect(sentenceFor(null, ["loss from ", bold, " in sales"])).toBeNull();
  });
});

describe("partsFor", () => {
  const P = { "New stock": "নতুন স্টক", "{n} pcs": "{n} পিস", "{a} runs out first": "আগে শেষ হবে {a}" };
  const el = { el: 1 };
  it("reads the text beside an icon as the whole phrase, every part of it", () => {
    expect(partsFor(P, [el, " ", "New stock · 152 pcs"])).toEqual([el, " ", "নতুন স্টক · 152 পিস"]);
  });
  it("keeps a name in a sentence where the other language wants it", () => {
    expect(partsFor(P, [el, " runs out first"])).toEqual(["আগে শেষ হবে ", el]);
  });
  it("leaves half a sentence alone", () => {
    expect(partsFor(P, ["New stock", el, " of Tee"])).toEqual(["New stock", el, " of Tee"]);
  });
});
