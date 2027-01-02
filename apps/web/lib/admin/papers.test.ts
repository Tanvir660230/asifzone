import { describe, expect, it } from "vitest";
import { formatSettingValue, settingLabel, settingPane } from "./settings-fields";

describe("the papers in the settings history", () => {
  it("says what changed on which paper", () => {
    expect(settingLabel("paperDesign")).toBe("Printed papers");
    expect(settingPane("paperDesign")).toBe("papers");
    expect(formatSettingValue("paperDesign", { invoice: { logo: true, note: "Thank you" }, payslip: { size: "80mm", signatures: false } })).toBe("Invoice: logo on, note Thank you; Payslip: paper size 80mm, signature lines off");
  });
  it("reads as the built-in look when nothing is changed", () => {
    expect(formatSettingValue("paperDesign", {})).toBe("Built-in look");
  });
});
