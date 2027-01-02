import { beforeAll, describe, expect, it } from "vitest";
import { setStoreConfig } from "@/lib/store-config";
import { wordFor } from "@/lib/ui-words";
import { BN } from "./bn";
import { formatRuleValue } from "./rule-words";
import { formatSettingValue } from "./settings-fields";
import { filterSettings, SETTINGS_GROUPS } from "./settings-map";

// Settings in Bangla (docs/ADMIN_LANGUAGE.md): the fixed words of a value change, what someone typed never does.
const t = (phrase: string) => wordFor(BN, phrase);
beforeAll(() => setStoreConfig({ currency: "BDT", timezone: "Asia/Dhaka" } as never));

describe("settings in the reader's language", () => {
  it("names a value, and leaves a typed text alone even when the list has that word", () => {
    expect(formatSettingValue("codEnabled", true, t)).toBe("চালু");
    expect(formatSettingValue("returnWindowDays", 7, t)).toBe("7 দিন");
    expect(formatSettingValue("newOrderForm", { parts: { coupon: "hide" }, cards: ["items", "customer", "address", "own"] }, t)).toBe("কুপন: লুকানো; ক্রম: আইটেম, কাস্টমার, ডেলিভারির ঠিকানা, আপনার ঘর");
    expect(formatSettingValue("storeName", "Store", t)).toBe("Store");
    expect(formatSettingValue("orderStatusWords", { PACKED: "Ready" }, t)).toMatch(/[\u0980-\u09FF].*: Ready$/);
  });
  it("names a rule's conditions and steps, and keeps its own title and tag", () => {
    const tags = new Map([["t1", "VIP"]]);
    expect(formatRuleValue("conditions", { dhaka: "outside", tagId: "t1" }, tags, t)).toBe("ঢাকার বাইরে, tagged VIP");
    expect(formatRuleValue("actions", [{ type: "task", title: "Call" }, { type: "hold", hours: 2 }], tags, t)).toBe("কাজ: Call · আটকে রাখা: 2 ঘণ্টা");
  });
  it("finds a setting by its Bangla name, and still by its English one", () => {
    const found = (q: string) => filterSettings([...SETTINGS_GROUPS], q, t).flatMap((g) => g.items.map((i) => i.id));
    expect(found("ডেলিভারি এলাকা")).toContain("zones");
    expect(found("delivery zones")).toContain("zones");
  });
});
