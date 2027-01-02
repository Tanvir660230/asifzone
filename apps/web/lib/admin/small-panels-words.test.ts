import { describe, expect, it } from "vitest";
import { BN } from "./bn";
import { orderStatusLabel } from "@/lib/format";
import { timelineLabel } from "./sentence-words";
import { stockReasonLabel } from "./stock-reasons";
import { fill, sentenceFor, wordFor } from "@/lib/ui-words";

const bn = (x: string) => wordFor(BN, x);
const same = (x: string) => x;

describe("the small panels in Bangla", () => {
  it("reads an order's history part by part", () => {
    expect(bn("Payment received · ৳1,500")).toBe("পেমেন্ট এসেছে · ৳1,500");
    expect(bn(`New status · ${orderStatusLabel("DELIVERED" as never)}`)).toMatch(/^নতুন অবস্থা · [ঀ-৿]/);
    expect(bn("Order change #2 · ৳900 → ৳1,200 · waiting for payment")).toBe("অর্ডার বদল #2 · ৳900 → ৳1,200 · টাকার অপেক্ষায়");
  });
  it("keeps an order number and a campaign's name in a customer's history", () => {
    expect(timelineLabel(bn, "Order AZ-20270102-7 placed")).toBe("অর্ডার AZ-20270102-7 এসেছে");
    expect(timelineLabel(bn, "SMS sent — Order Winter")).toBe("SMS পাঠানো হয়েছে — Order Winter");
    for (const x of ["Order AZ-1 placed", "SMS sent — Eid", "Bonus"]) expect(timelineLabel(same, x)).toBe(x);
  });
  it("has a word for every reason stock changed", () => {
    for (const r of ["ORDER", "CANCELLATION", "RETURN", "RESTOCK", "ADJUSTMENT", "IMPORT", "DAMAGED", "LOST", "PURCHASE_RECEIPT", "PURCHASE_RETURN", "PRODUCTION_ISSUE", "PRODUCTION_RETURN", "PRODUCTION_RECEIPT", "PACKAGING_USE"]) expect(bn(stockReasonLabel(r)), r).toMatch(/[ঀ-৿]/);
  });
  it("puts a date or a size where Bangla wants it", () => {
    const date = { at: "2 Jan" };
    expect(sentenceFor(BN, ["Was this parcel in your stock count of ", date, "?"])).toEqual([date, "-এর স্টক গোনায় কি এই পার্সেল ধরা হয়েছিল?"]);
    expect(fill(bn("{size} is too small — this is what comes back. Send {want}."), { size: "M", want: "L" })).toBe("M ছোট হবে, এভাবেই ফেরত আসে। L পাঠান।");
  });
});
