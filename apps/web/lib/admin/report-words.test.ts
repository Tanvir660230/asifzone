import { describe, expect, it } from "vitest";
import { METRIC_DEFINITIONS } from "@clothing-brand/shared";
import { GROUPING_LABEL } from "@/lib/admin/metric-drill";
import { partsFor, wordFor } from "@/lib/ui-words";
import { BN } from "./bn";

// Reports put most of their sentences together from figures: these are the ones a change to either side would quietly turn back to English.

const bangla = /[\u0980-\u09FF]/;
const t = (phrase: string) => wordFor(BN, phrase);
const figure = {};
const whole = (...parts: Array<string | object>) => partsFor(BN, parts).filter((p) => typeof p === "string").join("");

describe("reports in Bangla", () => {
  it("names every figure and every way to split one", () => {
    expect(METRIC_DEFINITIONS.map((d) => d.label).filter((label) => !bangla.test(t(label)))).toEqual([]);
    expect(Object.values(GROUPING_LABEL).filter((label) => !bangla.test(t(label)))).toEqual([]);
  });

  it("reads the summary sentences as one", () => {
    for (const end of [".", " (+5.1% vs prior).", " (-5.1% vs prior)."])
      expect(whole("Last 30 days: ", figure, " net sales across ", figure, ` orders${end}`), end).toMatch(/^গত 30 দিনে: /);
    expect(whole("Return rate is ", figure, " · 3 items low on stock.")).toBe("ফেরতের হার  · 3টা জিনিসের স্টক কম।");
    expect(t("January is on course")).toBe("January ঠিক পথে আছে");
    expect(whole("up ", figure)).toBe("বেড়েছে ");
  });

  it("says what moved a figure, up or down", () => {
    expect(t("+12 from more visitors")).toBe("ভিজিটর বাড়ায় +12");
    expect(t("−৳1,500 from smaller orders")).toBe("ছোট অর্ডার আসায় −৳1,500");
    expect(t("−৳1,500 in all")).toBe("মোট −৳1,500");
  });

  it("reads what the server writes", () => {
    expect(t("BDT 12,300 tied up in dead stock")).toBe("না চলা মালে 12,300 টাকা আটকে আছে");
    expect(t("Net sales down 4.2% this month")).toBe("এ মাসে বিক্রি 4.2% কমেছে");
    // a product's name in it: stays whole
    expect(t("Likely best seller: Winter jacket")).toBe("Likely best seller: Winter jacket");
  });
});
