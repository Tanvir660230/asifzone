import { AUDIT_DEEDS, AUDIT_SUBJECTS, auditDeed } from "@/lib/admin/audit-words";
import { upperFirst } from "@/lib/format";

const spelled = (code: string) => upperFirst(code.replace(/[._]/g, " ").toLowerCase());
const own = (words: Readonly<Record<string, string>>, key: string) => (Object.hasOwn(words, key) ? words[key] : undefined);

/** What a change in the books was about: the part before the dot of the action the API writes ("bank_line.match"). */
const AREAS: Readonly<Record<string, string>> = {
  account: "Chart of accounts",
  ad_campaign: "Ads",
  ad_spend: "Ads",
  bank_line: "Bank lines",
  bank_match: "Bank matching",
  bank_reconciliation: "Bank matching",
  budget: "Budgets",
  business: "Settings",
  cash_count: "Cash counts",
  commitment: "Recurring costs",
  cost_profile: "Product costs",
  courier_claim: "Courier claims",
  courier_payouts: "Courier and gateway payouts",
  courier_rate_card: "Courier rates",
  cutover: "Opening stock value",
  depreciation: "Depreciation",
  equity: "Partners",
  event: "Accounting events",
  exception: "Missing costs & exceptions",
  expense: "Expenses",
  financial_account: "Money accounts",
  fixed_asset: "Fixed assets",
  goods_receipt: "Goods received",
  journal: "Journals",
  landed_cost: "Landed costs",
  loan: "Loans",
  mapping: "Account mapping",
  movement: "Money movements",
  opening: "Opening balances",
  owner_advance: "Partners",
  packing_rule: "Packing rules",
  payroll: "Payroll",
  period: "Month end",
  prepaid: "Prepaid costs",
  profit_share_adjustment: "Partner shares",
  profit_share_period: "Partner shares",
  purchase_order: "Purchase orders",
  purchase_return: "Supplier returns",
  reconciliation: "Books health check",
  settlement: "Courier and gateway payouts",
  settlement_line: "Courier and gateway payouts",
  stock_count: "Stock counts",
  supplier: "Suppliers",
  supplier_allocation: "Supplier payments",
  supplier_invoice: "Supplier bills",
  tax_code: "Purchase tax codes",
};

/** "goods_receipt.delete_draft" → what it was about and what happened, each on its own so each has its word. */
export function financeAction(action: string): { area: string; deed: string | null } {
  const [area = "", ...rest] = action.split(".");
  return { area: own(AREAS, area) ?? spelled(area), deed: rest.length ? auditDeed(rest.join("_")) : null };
}

/** The account each automatic entry uses (apps/api account mapping keys). One without a word is spelled from its key. */
const MAPPINGS: Readonly<Record<string, string>> = {
  "revenue.merchandise": "Product sales",
  "revenue.shipping": "Delivery charged to customers",
  "revenue.returns_refunds": "Returns and refunds",
  "revenue.outside_sales": "Sales outside the website",
  "cogs.goods": "Cost of products sold",
  "cogs.packaging": "Packaging used",
  "expense.advertising": "Advertising",
  "expense.courier_fees": "Courier charges",
  "expense.gateway_fees": "Online payment fees",
  "expense.salaries": "Salaries",
  "expense.sms": "SMS cost",
  "expense.interest": "Loan interest",
  "expense.depreciation": "Depreciation",
  "asset.inventory": "Stock",
  "asset.prepaid": "Costs paid ahead",
  "asset.receivable_trade": "Owed by customers",
  "liability.payable_trade": "Owed to suppliers",
  "liability.loans": "Loans",
  "liability.salaries_payable": "Salaries to pay",
  "liability.store_credit": "Store credit",
  "equity.owner_capital": "Owner's capital",
  "equity.owner_drawings": "Money taken by the owner",
  "equity.opening_balance": "Opening balances",
  "clearing.cod": "Cash on delivery at the courier",
};
export const mappingName = (key: string): string => own(MAPPINGS, key) ?? spelled(key.split(".").slice(1).join(" "));

/** For the test that each has its Bangla. */
export const FINANCE_WORDS: readonly string[] = [...new Set([...Object.values(AREAS), ...Object.values(MAPPINGS)])];

/** A month-end step's detail, translated around the names in it: "Not recorded: Rent, Internet." keeps the names, while the
 * names after "Difference" are the books' own checks and have their own words. */
export function stepDetail(detail: string, say: (phrase: string) => string): string {
  const m = /^(Not recorded|Not reconciled to \S+|Difference|\d+ days? without spend or a confirmed zero): (.+)\.$/.exec(detail);
  if (!m) return say(detail);
  const names = m[1] === "Difference" ? m[2]!.split(", ").map(say).join(", ") : m[2];
  return `${say(m[1]!)}: ${names}.`;
}

export const RECONCILIATION_STATUS = { IN_PROGRESS: "in progress", COMPLETED: "completed", ABANDONED: "abandoned" } as const;
export const STATEMENT_LINE_STATUS = { UNMATCHED: "unmatched", PARTIALLY_MATCHED: "partly matched", MATCHED: "matched", ADJUSTMENT_REQUIRED: "adjustment needed", RECONCILED: "reconciled" } as const;

/** The activity log is stored with the API's codes, and people search for the words they see. "Bank lines Matched", in either
 * language, becomes "bank_line.|BankTransaction .match": words apart, "|" between either-or. Undefined when nothing in the
 * text is one of our words. */
export function auditSearchCodes(text: string, say: (phrase: string) => string): string | undefined {
  const codes = new Map<string, Set<string>>();
  const learn = (words: Readonly<Record<string, string>>, code: (key: string) => string) => {
    for (const [key, word] of Object.entries(words)) for (const shown of [word, say(word)]) codes.set(shown.toLowerCase(), (codes.get(shown.toLowerCase()) ?? new Set()).add(code(key)));
  };
  learn(AREAS, (key) => `${key}.`);
  learn(AUDIT_SUBJECTS, (key) => key);
  learn(AUDIT_DEEDS, (key) => `.${key}`);
  let rest = ` ${text.toLowerCase().replace(/·/g, " ").replace(/\s+/g, " ").trim()} `;
  const found: string[] = [];
  for (const shown of [...codes.keys()].sort((a, b) => b.length - a.length)) {
    if (!rest.includes(` ${shown} `)) continue;
    rest = rest.replace(` ${shown} `, () => " ");
    found.push([...codes.get(shown)!].join("|"));
  }
  return found.length ? [...found, ...rest.split(" ").filter(Boolean)].join(" ") : undefined;
}
