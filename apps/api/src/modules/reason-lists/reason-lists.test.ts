import { describe, expect, it } from "vitest";
import { REASON_LISTS, REASON_LIST_DEFS, cancelNoteFor, classifyCancelNote, mergeReasonList, offeredReasons, pickedCancelReason, placeOrderHoldSchema, readCancelNote, readReasonList, reasonWords, type StaffReason } from "@clothing-brand/shared";

const own = (id: string, label: string, meaning: string | null, hidden = false): StaffReason => ({ id: `own_${id}`, label, meaning, hidden });
const ok = (r: ReturnType<typeof mergeReasonList>) => {
  if ("problem" in r) throw new Error(r.problem);
  return r.items;
};
const cancel = () => readReasonList("cancel", null);

describe("reason lists", () => {
  it("a store that changed nothing sees today's lists", () => {
    expect(offeredReasons(cancel()).map((r) => r.label)).toEqual(["Said no", "Size problem", "Price or delivery", "Not reached", "Wrong number", "Duplicate order", "Fake order", "Risky customer"]);
    expect(offeredReasons(readReasonList("hold", undefined)).map((r) => r.id)).toEqual(["ON_A_DATE", "AFTER_PAYDAY", "AWAY", "DECIDING", "OTHER"]);
    expect(offeredReasons(readReasonList("callback", [])).map((r) => r.label)).toEqual(["Will ask family", "Busy now", "Arranging the money", "Wants photos on WhatsApp"]);
    for (const list of REASON_LISTS) for (const r of REASON_LIST_DEFS[list].builtIn) expect(reasonWords(list, r)).toBeNull();
  });

  it("broken saved data falls back to the built-in list, and a new built-in reason is added to an old list", () => {
    expect(readReasonList("price", { nonsense: true })).toHaveLength(4);
    const saved = cancel().filter((r) => r.id !== "risky");
    expect(readReasonList("cancel", saved).at(-1)!.id).toBe("risky");
  });

  it("an own reason must count as something, and a built-in one can't be moved to another meaning", () => {
    expect(mergeReasonList("cancel", cancel(), [...cancel(), own("aaaaaa", "Going abroad", "holiday")])).toHaveProperty("problem");
    expect(mergeReasonList("price", readReasonList("price", null), [own("aaaaaa", "Eid offer", "x")])).toHaveProperty("problem");
    const moved = ok(mergeReasonList("cancel", cancel(), cancel().map((r) => (r.id === "fake" ? { ...r, meaning: "size" } : r))));
    expect(moved.find((r) => r.id === "fake")!.meaning).toBe("fake");
  });

  it("leaving a reason out hides it, and 'Other' always stays", () => {
    const hold = readReasonList("hold", null);
    const items = ok(mergeReasonList("hold", hold, hold.filter((r) => r.id === "AWAY").map((r) => ({ ...r }))));
    expect(offeredReasons(items).map((r) => r.id)).toEqual(["AWAY", "OTHER"]);
    expect(items).toHaveLength(hold.length);
    expect(ok(mergeReasonList("hold", hold, hold.map((r) => ({ ...r, hidden: true })))).filter((r) => !r.hidden).map((r) => r.id)).toEqual(["OTHER"]);
  });

  it("refuses the same words twice, an empty list and an unknown id", () => {
    expect(mergeReasonList("cancel", cancel(), [...cancel(), own("aaaaaa", "said NO", "declined")])).toEqual({ problem: '"said NO" is in the list twice' });
    expect(mergeReasonList("price", readReasonList("price", null), readReasonList("price", null).map((r) => ({ ...r, hidden: true })))).toEqual({ problem: "Show at least one reason" });
    expect(mergeReasonList("cancel", cancel(), [{ ...own("aaaaaa", "Hello", "declined"), id: "made_up" }])).toHaveProperty("problem");
  });

  it("reads an own reason back as what it counts as, before and after a rename", () => {
    const first = ok(mergeReasonList("cancel", cancel(), [...cancel(), own("bought1", "Price was fine, bought nearby", "declined")]));
    // The built-in reading alone would call this a price problem.
    expect(classifyCancelNote("Price was fine, bought nearby")).toBe("price");
    expect(readCancelNote("Price was fine, bought nearby: on Friday", first)).toEqual({ reason: "declined", own: "Price was fine, bought nearby" });
    expect(readCancelNote("Declined on call: Price was fine, bought nearby", first).reason).toBe("declined");

    const renamed = ok(mergeReasonList("cancel", first, first.map((r) => (r.id === "own_bought1" ? { ...r, label: "Bought elsewhere" } : r))));
    expect(readCancelNote("Price was fine, bought nearby", renamed)).toEqual({ reason: "declined", own: "Bought elsewhere" });
    expect(readCancelNote("Bought elsewhere", renamed)).toEqual({ reason: "declined", own: "Bought elsewhere" });
  });

  it("a renamed built-in reason writes its new words and keeps counting; notes from before read as they did", () => {
    const items = ok(mergeReasonList("cancel", cancel(), cancel().map((r) => (r.id === "risky" ? { ...r, label: "বিশ্বাসযোগ্য না" } : r))));
    const risky = items.find((r) => r.id === "risky")!;
    expect(cancelNoteFor(risky)).toBe("বিশ্বাসযোগ্য না");
    expect(readCancelNote("বিশ্বাসযোগ্য না: ৩টা ফেরত", items)).toEqual({ reason: "risky", own: null });
    for (const note of ["Risky customer (courier record)", "nibe na", "Customer declined", "", "phone off", "Order cancelled"]) expect(readCancelNote(note, items).reason).toBe(classifyCancelNote(note));
  });

  it("matches whole words, the longest first", () => {
    const items = ok(mergeReasonList("cancel", cancel(), [...cancel(), own("shortx", "Gift", "other"), own("longxx", "Gift came late", "declined")]));
    expect(readCancelNote("Gift came late", items).reason).toBe("declined");
    expect(readCancelNote("Gifted to someone", items).own).toBeNull();
    expect(pickedCancelReason("Gift came late: sorry", items)!.id).toBe("own_longxx");
    expect(pickedCancelReason("Customer declined: no", items)!.id).toBe("declined");
  });

  it("a hold for an own reason that counts as Other needs no note; plain Other still does", () => {
    const base = { deliverOn: "2030-01-01", reason: "OTHER" as const };
    expect(placeOrderHoldSchema.safeParse(base).success).toBe(false);
    expect(placeOrderHoldSchema.safeParse({ ...base, reasonId: "OTHER" }).success).toBe(false);
    expect(placeOrderHoldSchema.safeParse({ ...base, reasonId: "own_exam01" }).success).toBe(true);
  });
});
