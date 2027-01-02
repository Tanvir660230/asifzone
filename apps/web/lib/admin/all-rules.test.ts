import { beforeAll, describe, expect, it } from "vitest";
import { updateSettingsSchema, type StoreSettings } from "@clothing-brand/shared";
import { setStoreConfig } from "@/lib/store-config";
import { ruleRows } from "./all-rules";
import { settingLabel } from "./settings-fields";

const settings = (v: Record<string, unknown>) => v as unknown as StoreSettings;
const row = (v: Record<string, unknown>, originals: Record<string, unknown>, field: string) => ruleRows(settings(v), originals as never).find((r) => r.field === field);

describe("All rules", () => {
  beforeAll(() => setStoreConfig({ currency: "BDT" } as never));

  it("says what differs from the start, whatever form the value comes in", () => {
    expect(row({ duplicateOrderHours: 24 }, { duplicateOrderHours: 48 }, "duplicateOrderHours")).toMatchObject({ now: "24 hours", original: "48 hours", changed: true, canPutBack: true });
    expect(row({ courierReturnFeeDhaka: "60" }, { courierReturnFeeDhaka: 60 }, "courierReturnFeeDhaka")).toMatchObject({ changed: false, canPutBack: false });
    expect(row({ paperDesign: undefined }, { paperDesign: null }, "paperDesign")).toMatchObject({ now: "Built-in look", changed: false });
  });
  it("leaves out old copies, and online payment is only changed where its keys are checked", () => {
    expect(row({ shippingFeeDhaka: 80 }, { shippingFeeDhaka: 60 }, "shippingFeeDhaka")).toBeUndefined();
    expect(row({ onlinePaymentEnabled: false }, { onlinePaymentEnabled: true }, "onlinePaymentEnabled")).toMatchObject({ changed: true, canPutBack: false });
  });
  it("links to the card that holds the rule, and says choices in words", () => {
    expect(row({ billUnitsCheck: "ALWAYS" }, { billUnitsCheck: "SEVERAL" }, "billUnitsCheck")).toMatchObject({ href: "/admin/settings?pane=operations#settings-section-buying", now: "Always", original: "For several items" });
  });
  it("every setting that can be saved has a name people can read", () => {
    const unnamed = Object.keys(updateSettingsSchema.innerType().shape).filter((f) => settingLabel(f) === f);
    expect(unnamed).toEqual([]);
  });
});
