import { describe, expect, it } from "vitest";
import { pickHighlight } from "./review-highlight";

const r = (rating: number, body: string, isVerifiedPurchase = false) => ({ rating, body, isVerifiedPurchase });

describe("pickHighlight", () => {
  it("shows nothing without a written review of four stars or more", () => {
    expect(pickHighlight([])).toBeNull();
    expect(pickHighlight([r(5, ""), r(5, "ভালো"), r(3, "মোটামুটি মানের জ্যাকেট, চলে")])).toBeNull();
  });

  it("never quotes a review the owner kept out of the highlight", () => {
    const complaint = { ...r(5, "দামের তুলনায় মান ভালো না, এই দামে আরও ভালো পাওয়া যায়", true), canFeature: false };
    const plain = r(4, "বেশ ভালো, কাপড় আরাম দায়ক এবং মাপ ঠিক আছে");
    expect(pickHighlight([complaint, plain])).toBe(plain);
    expect(pickHighlight([complaint])).toBeNull();
  });

  it("prefers the higher rating, then a verified buyer, then the fuller text", () => {
    const four = r(4, "বেশ ভালো, কাপড় আরাম দায়ক এবং মাপ ঠিক আছে", true);
    const fiveShort = r(5, "খুব ভালো জ্যাকেট");
    const fiveVerified = r(5, "খুব ভালো জ্যাকেট", true);
    expect(pickHighlight([four, fiveShort])).toBe(fiveShort);
    expect(pickHighlight([fiveShort, fiveVerified])).toBe(fiveVerified);
    const fiveLong = r(5, "খুব ভালো জ্যাকেট, কাপড় মোটা আর সেলাই সুন্দর। ডেলিভারিও তাড়াতাড়ি পেয়েছি।");
    expect(pickHighlight([fiveShort, fiveLong])).toBe(fiveLong);
  });
});
