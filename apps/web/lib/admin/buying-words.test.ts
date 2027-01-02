import { describe, expect, it } from "vitest";
import { GRN_STATUS_LABEL, INVOICE_LINE_LABEL, INVOICE_STATUS_LABEL, PO_STATUS_LABEL, RETURN_STATUS_LABEL } from "@/components/admin/purchasing/status";
import { KIND_LABEL } from "@/lib/api/cost-sheets";
import { fill, wordFor } from "@/lib/ui-words";
import { BN } from "./bn";

const t = (phrase: string) => wordFor(BN, phrase);

describe("buying in Bangla", () => {
  it("has a word for every document status, bill line and kind of cost", () => {
    const english = [PO_STATUS_LABEL, GRN_STATUS_LABEL, RETURN_STATUS_LABEL, INVOICE_STATUS_LABEL, INVOICE_LINE_LABEL, KIND_LABEL].flatMap((labels) => Object.values(labels)).filter((label) => t(label) === label);
    expect(english).toEqual([]);
  });

  // The API names these (apps/api/src/domain/finance/statements.service.ts); the page shows them as they come.
  it("has a word for every section of the financial statements", () => {
    const sections = ["Revenue", "Cost of goods sold", "Operating expenses", "Other income", "Other expenses", "Assets", "Liabilities", "Equity", "Operating activities — working capital", "Investing activities", "Financing activities"];
    expect(sections.filter((section) => t(section) === section)).toEqual([]);
  });

  it("keeps amounts, dates and names as they are inside a sentence", () => {
    expect(t("1 Jan 2027 to 2 Jan 2027")).toBe("1 Jan 2027 থেকে 2 Jan 2027");
    expect(t("Next instalment 5 Jan · $1,200 still owed")).toBe("পরের কিস্তি 5 Jan · $1,200 বাকি");
    expect(fill(t("Pay {name}"), { name: "Posted Traders" })).toBe("টাকা দিন: Posted Traders");
  });
});
