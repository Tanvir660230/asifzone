import { describe, expect, it } from "vitest";
import { CANCEL_REASONS, CANCEL_REASON_LABELS, cancelReasonNote, classifyCancelNote } from "@clothing-brand/shared";

// Staff write cancellation reasons by hand, mostly in Banglish — these are the kinds of notes stores actually see
// (a bare phone number, "nibe na", "phone dhore na"…). The report groups them; new cancellations pick a reason chip.

describe("classifyCancelNote", () => {
  const cases: Array<[string | null, string]> = [
    ["nibe na", "declined"],
    ["Nibe na", "declined"],
    ["nibena", "declined"],
    ["lagbe na ar", "declined"],
    ["Declined on call: customer changed mind", "declined"],
    ["Cancelled by the customer from the SMS link", "declined"],
    ["phone dhore na", "no_answer"],
    ["Phone off", "no_answer"],
    ["phone off", "no_answer"],
    ["Confirmation call: No answer (3 of 3 unanswered)", "no_answer"],
    ["call dhorena 3 bar", "no_answer"],
    ["wrong number", "wrong_number"],
    ["vul number", "wrong_number"],
    ["duplicate order", "duplicate"],
    ["same order 2 bar", "duplicate"],
    ["fake order", "fake"],
    ["dam beshi", "price"],
    ["delivery charge beshi bolse", "price"],
    ["Cancelled", "unspecified"],
    ["cancel", "unspecified"],
    ["", "unspecified"],
    [null, "unspecified"],
    // What staff type after "Declined on call": the words count, not the prefix.
    ["Declined on call: Call dhorena", "no_answer"],
    ["Declined on call: Phone offf", "no_answer"],
    ["Declined on call: Wrong Numbar", "wrong_number"],
    ["Declined on call: Dublicate", "duplicate"],
    ["Declined on call: Size issu", "size"],
    ["Declined on call: 46 Chest", "size"],
    ["Size Issu", "size"],
    ["Declined on call: Rating kharap", "risky"],
    ["Declined on call: call dore na", "no_answer"],
    ["Declined on call: No response", "no_answer"],
    ["Not reached after 3 calls — cancelled automatically", "no_answer"],
    ["Declined on call: 110KG", "size"],
    ["Declined on call: Emnei", "declined"],
    ["Declined on call: NKG", "declined"],
    ["Declined on call: Price or delivery charge too high", "price"],
    ["01700000000", "other"],
    ["adjust", "other"],
  ];
  it.each(cases)("%s → %s", (note, reason) => {
    expect(classifyCancelNote(note)).toBe(reason);
  });

  it("every reason a chip writes is read back as that same reason", () => {
    for (const r of CANCEL_REASONS) {
      if (r === "unspecified") continue;
      expect(classifyCancelNote(cancelReasonNote(r))).toBe(r);
      expect(classifyCancelNote(`${cancelReasonNote(r)}: called twice`)).toBe(r);
    }
  });

  it("has a label for every reason", () => {
    for (const r of CANCEL_REASONS) expect(CANCEL_REASON_LABELS[r]).toBeTruthy();
  });
});
