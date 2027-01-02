import type { PaperDesign, PaperKind } from "@clothing-brand/shared";

/** What each paper is called, and where it is printed from. */
export const PAPER_NAMES: Record<PaperKind, { one: string; many: string; from: string }> = {
  invoice: { one: "Invoice", many: "Invoices", from: "Printed from an order. Customers see the full-sheet one in their account too." },
  voucher: { one: "Voucher", many: "Vouchers", from: "Printed from a purchase, to keep or to hand to the supplier." },
  statement: { one: "Statement", many: "Statements", from: "Printed from a supplier's account." },
  receipt: { one: "Receipt", many: "Receipts", from: "Printed from a payment on an order, for the customer." },
  payslip: { one: "Payslip", many: "Payslips", from: "Printed from a pay run." },
};

/** Each part of a paper, as Settings and its history name it. */
export const PAPER_PARTS: Record<keyof PaperDesign, string> = {
  size: "paper size",
  logo: "logo",
  contact: "phone and email",
  address: "shop address",
  signatures: "signature lines",
  codes: "product codes",
  note: "note",
};
