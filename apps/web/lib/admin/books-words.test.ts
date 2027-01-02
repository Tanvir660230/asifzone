import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { wordFor } from "@/lib/ui-words";
import { BN } from "./bn";
import { FINANCE_WORDS, RECONCILIATION_STATUS, STATEMENT_LINE_STATUS, auditSearchCodes, financeAction, mappingName, stepDetail } from "./finance-words";

const t = (phrase: string) => wordFor(BN, phrase);
const untranslated = (phrases: readonly string[]) => phrases.filter((phrase) => t(phrase) === phrase);
const api = (file: string) => readFileSync(resolve(__dirname, "../../../api/src/domain/finance", file), "utf8").replace(/\r\n/g, "\n");

describe("the accountant's pages in Bangla", () => {
  it("has a word for every area, mapping and status", () => {
    expect(untranslated([...FINANCE_WORDS, ...Object.values(RECONCILIATION_STATUS), ...Object.values(STATEMENT_LINE_STATUS)])).toEqual([]);
  });

  // The API names the checks and the month-end steps; the pages show them as they come.
  it("has a word for every books check", () => {
    const texts = [...api("reconciliation.service.ts").matchAll(/^ {4}(?:label|description): "([^"]+)"/gm)].map((m) => m[1]!);
    expect(texts.length).toBeGreaterThan(40);
    expect(untranslated(texts)).toEqual([]);
  });

  it("has a word for every month-end step", () => {
    const steps = [...api("finance-alerts.service.ts").matchAll(/step\(\{\s*key: "[a-z]+",\s*label: "([^"]+)"/g)].map((m) => m[1]!);
    expect(steps.length).toBeGreaterThan(10);
    expect(untranslated(steps)).toEqual([]);
  });

  it("keeps the names in a month-end step and translates the checks", () => {
    expect(stepDetail("Not recorded: Rent, Posted.", t)).toBe("লেখা নেই: Rent, Posted.");
    expect(stepDetail("Not reconciled to 2026-12-31: City Bank.", t)).toBe("2026-12-31 পর্যন্ত মেলানো হয়নি: City Bank.");
    expect(stepDetail("Difference: Ledger integrity, Order receivables.", t)).toBe("ফারাক: খাতা নিজে মেলে কিনা, অর্ডারের পাওনা.");
    expect(stepDetail("2 days without spend or a confirmed zero: Eid (2).", t)).toBe("2 দিনের খরচ লেখা নেই, শূন্য বলেও নিশ্চিত করা নেই: Eid (2).");
    expect(stepDetail("Pay run PR-003 posted.", t)).toBe("মাসের বেতন PR-003 পাকা হয়েছে।");
    expect(stepDetail("No pay run for 2026-12.", t)).toBe("2026-12 মাসের বেতন বানানো হয়নি।");
  });

  it("turns the words the activity log shows back into its codes, in either language", () => {
    expect(auditSearchCodes("Bank lines Matched", t)).toBe("bank_line.|BankTransaction .match");
    expect(auditSearchCodes(`${t("Journals")} · ${t("Posted")} rent`, t)).toBe("journal.|JournalEntry .post rent");
    expect(auditSearchCodes("rent march", t)).toBeUndefined();
  });

  it("names a change in the books and spells one it doesn't know", () => {
    expect(financeAction("goods_receipt.delete_draft")).toEqual({ area: "Goods received", deed: "Draft deleted" });
    expect(financeAction("new_thing.do_it")).toEqual({ area: "New thing", deed: "Do it" });
    expect(mappingName("revenue.merchandise")).toBe("Product sales");
    expect(mappingName("expense.new_cost")).toBe("New cost");
  });
});
