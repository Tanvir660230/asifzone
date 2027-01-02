import { describe, expect, it } from "vitest";
import { BN } from "@/lib/admin/bn";
import { AUDIT_WORDS, auditDeed, auditSubject } from "@/lib/admin/audit-words";

describe("the audit log's words", () => {
  it("says the code names the API writes in plain words", () => {
    expect(auditSubject("ProductionOrder")).toBe("Production runs");
    expect(auditSubject("courier_note_rules")).toBe("Courier notes");
    expect(auditDeed("two_step_on")).toBe("Two-step sign-in on");
  });

  it("still reads as words for a name nobody has written yet", () => {
    expect(auditSubject("FinanceBrand")).toBe("Finance brand");
    expect(auditDeed("resend_code")).toBe("Resend code");
    expect(auditSubject("constructor")).toBe("Constructor");
  });

  it("has Bangla for each of them", () => {
    expect(AUDIT_WORDS.filter((word) => !(word in BN))).toEqual([]);
  });
});
