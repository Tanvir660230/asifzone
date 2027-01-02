import { describe, expect, it } from "vitest";
import { BOM_STATUS_LABEL, COST_GROUP_LABEL, MO_STATUS_LABEL } from "@/components/admin/manufacturing/status";
import { MATERIAL_TYPE_LABEL } from "@/lib/api/manufacturing";
import { fill, wordFor } from "@/lib/ui-words";
import { BN } from "./bn";

const t = (phrase: string) => wordFor(BN, phrase);

describe("production in Bangla", () => {
  it("has a word for every status, kind of cost and kind of material", () => {
    const english = [BOM_STATUS_LABEL, COST_GROUP_LABEL, MO_STATUS_LABEL, MATERIAL_TYPE_LABEL].flatMap((labels) => Object.values(labels)).filter((label) => t(label) === label);
    expect(english).toEqual([]);
  });

  it("keeps names and amounts as they are inside a sentence", () => {
    expect(fill(t("{number} is {status}"), { number: "MO-7", status: t(MO_STATUS_LABEL.APPROVED) })).toBe("MO-7 এখন অনুমোদিত");
    expect(fill(t("need {needed}, {have} in stock — {short} short"), { needed: "40 yd", have: "10", short: "30 yd" })).toBe("লাগবে 40 yd, স্টকে 10, কম 30 yd");
    expect(t("12 accepted · 2 rejected")).toBe("12টা ঠিক আছে · 2টা বাতিল");
  });

  it("asks for the checks that stop a run from closing", () => {
    for (const count of ["1 production cost", "3 production costs"]) expect(t(`${count} waiting for approval — approve or void`)).toContain("অনুমোদনের অপেক্ষায়");
    for (const count of ["1 draft delivery", "3 draft deliveries"]) expect(t(`${count} — post or delete`)).toContain("খসড়া চালান");
  });
});
