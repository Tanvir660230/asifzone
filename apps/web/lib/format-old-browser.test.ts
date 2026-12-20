import { afterEach, describe, expect, it, vi } from "vitest";
import { currencySymbol, formatMoney } from "@clothing-brand/shared";

// Browsers from before 2020–21 (Chrome < 77, Safari < 14.1 — still seen on old Android phones and iPhones) throw a
// RangeError for `currencyDisplay: "narrowSymbol"`. A price that throws takes the whole page down with it.
const Real = Intl.NumberFormat;
function withoutNarrowSymbol() {
  vi.stubGlobal("Intl", {
    ...Intl,
    NumberFormat: function (locale: string, options?: Intl.NumberFormatOptions) {
      if ((options?.currencyDisplay as string) === "narrowSymbol") throw new RangeError("Value narrowSymbol out of range for Intl.NumberFormat options property currencyDisplay");
      return new Real(locale, options);
    },
  });
}

describe("prices on a browser without narrowSymbol", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("still formats an amount instead of throwing", () => {
    withoutNarrowSymbol();
    expect(formatMoney(1500, "BDT")).toContain("1,500");
    expect(formatMoney(179120.5, "BDT")).toContain("179,120.50");
  });

  it("still gives a currency symbol", () => {
    withoutNarrowSymbol();
    expect(currencySymbol("BDT").length).toBeGreaterThan(0);
  });
});
