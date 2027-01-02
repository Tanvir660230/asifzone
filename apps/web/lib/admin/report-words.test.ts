import { describe, expect, it } from "vitest";
import { METRIC_DEFINITIONS } from "@clothing-brand/shared";
import { GROUPING_LABEL } from "@/lib/admin/metric-drill";
import { partsFor, wordFor } from "@/lib/ui-words";
import { BN } from "./bn";
import { splitLabel } from "./split-label";
import { stockReasonLabel } from "./stock-reasons";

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

  it("reads a sentence with a link in it as one", () => {
    const starts = [
      ["No ad spend recorded for these campaigns yet, so this shows what each one brought but not whether it paid off. Add the campaigns (with their Meta campaign id) in", " ", figure, " ", "or connect Meta there, and spend, real ROAS and profit appear here."],
      ["Needs the Facebook Page or WhatsApp connected in", " ", figure, ", with a token that has page_events / whatsapp_business_manage_events."],
      ["No ad platform is connected for server reports yet. Connect Meta, TikTok or Google Ads delivered orders in", " ", figure, " ", "and every delivered website order is reported to it, so ads learn from parcels that were accepted, not just orders placed."],
      ["Click and scroll heatmaps are off. To turn them on, set ", figure, " ", "(a free", " ", figure, " ", "project id) in the website's setup."],
    ];
    for (const parts of starts) expect(whole(...parts), String(parts[0])).toMatch(bangla);
  });

  it("names the rows of a split figure, and leaves names alone", () => {
    expect(splitLabel(t, "payment_method", { key: "COD", label: "COD" })).toBe("ক্যাশ অন ডেলিভারি");
    expect(splitLabel(t, "source", { key: "FRIEND", label: "FRIEND" })).toBe("বন্ধু বা আত্মীয়");
    expect(splitLabel(t, "weekday", { key: "0", label: "Sunday" })).toBe("রবিবার");
    expect(splitLabel(t, "category", { key: "not_recorded", label: "Not recorded (before Phase 6)" })).toBe("লেখা নেই");
    // a product called like a word of the console
    expect(splitLabel(t, "product", { key: "p1", label: "Order" })).toBe("Order");
  });

  it("names every reason a stock number changed", () => {
    for (const reason of ["ORDER", "RESTOCK", "ADJUSTMENT", "RETURN", "CANCELLATION", "IMPORT", "DAMAGED", "LOST", "PURCHASE_RECEIPT", "PURCHASE_RETURN", "PRODUCTION_ISSUE", "PRODUCTION_RETURN", "PRODUCTION_RECEIPT", "PACKAGING_USE"])
      expect(t(stockReasonLabel(reason)), reason).toMatch(bangla);
  });

  it("reads what the server writes", () => {
    expect(t("BDT 12,300 tied up in dead stock")).toBe("না চলা মালে 12,300 টাকা আটকে আছে");
    expect(t("Net sales down 4.2% this month")).toBe("এ মাসে বিক্রি 4.2% কমেছে");
    // a product's name in it: stays whole
    expect(t("Likely best seller: Winter jacket")).toBe("Likely best seller: Winter jacket");
  });
});
