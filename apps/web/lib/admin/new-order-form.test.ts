import { describe, expect, it } from "vitest";
import { formatSettingValue, settingLabel, settingPane } from "./settings-fields";

describe("New order form in the settings history", () => {
  it("says what was changed in plain words", () => {
    expect(settingLabel("newOrderForm")).toBe("New order form");
    expect(settingPane("newOrderForm")).toBe("neworder");
    expect(formatSettingValue("newOrderForm", { parts: { heardFrom: "must", coupon: "hide" }, cards: ["items", "customer", "address", "own"] })).toBe(
      "Where did they see us?: required; Coupon: hidden; order: Items, Customer, Delivery address, Your fields",
    );
    expect(formatSettingValue("newOrderForm", {})).toBe("Built-in form");
  });
});
