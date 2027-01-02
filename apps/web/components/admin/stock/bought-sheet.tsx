"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { billUnitsNeeded } from "@clothing-brand/shared";
import { Check, Plus, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { useDiscardGuard } from "@/components/ui/discard-guard";
import { SearchInput } from "@/components/ui/search-input";
import { Select } from "@/components/ui/select";
import { SegmentedControl } from "@/components/ui/tabs";
import { Table } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api-client";
import { useCapabilities } from "@/hooks/use-capability";
import * as financeApi from "@/lib/api/finance";
import * as purchasingApi from "@/lib/api/purchasing";
import * as stockApi from "@/lib/api/stock";
import type { StockItem, StockOverview, StockProblem, StockPurchase } from "@/lib/api/stock";
import { formatPrice, storeCurrencySymbol } from "@/lib/format";
import { idempotencyKeyFor, settleIdempotencyKey } from "@/lib/idempotency";
import { cn } from "@/lib/utils";
import { byProduct, colorOf, num, sizeOf, spreadWords, todayLocal, variantWords } from "./stock-shared";
import { ProblemAlert } from "./stock-problem";
import { SupplierPicker } from "../people/supplier-picker";
import { UiText } from "@/components/ui/ui-text";

/** How the goods are paid for today: all of it, a part, or nothing yet (the rest stays owed to the supplier). */
type PayWay = "full" | "part" | "later";
const PAY_WAYS: ReadonlyArray<{ value: PayWay; label: string; testId: string }> = [
  { value: "full", label: "Paid in full", testId: "bought-pay-full" },
  { value: "part", label: "Paid part", testId: "bought-pay-part" },
  { value: "later", label: "Pay later", testId: "bought-pay-later" },
];
const moneyOk = (v: string) => /^\d+(\.\d{1,2})?$/.test(v.trim());

const OWNER = "owner";
/** Owner decision Q14 = B: the owner's own money is chosen per purchase as capital (OWNER) or owed back to him. */
const OWNER_REPAY = "owner-repay";
const PAYING = new Set(["CASH", "BANK", "MOBILE_WALLET"]);
const NO_OVERDRAFT = new Set(["CASH", "MOBILE_WALLET"]);
const DEFAULT_SUPPLIER = "Local market";
// browser storage is already per store (each store has its own domain), so the key names no store
const DRAFT_KEY = "admin:purchase-draft:v1";

/** Something that can be bought: one variant, or a product whose colours × sizes are entered as a grid. */
interface Choice { id: string; label: string; detail: string; variants: StockItem[]; grid: boolean }
/** `buy`: a material entered in how it was bought (2 litres) — `qty` then holds it converted to the stock unit (2000 ml), or
 * "" when that isn't a whole number of stock units (`buy.inexact` says what it came to). `discount` and `damaged` (stock units,
 * single items only) are optional (docs/MATERIALS_PURCHASING.md §3). */
interface Line {
  key: string;
  choice: Choice;
  qty: Record<string, string>;
  amount: string;
  /** Typed price per bill unit; the line total is worked out from it (undefined once a total is typed). */
  price?: string;
  discount?: string;
  damaged?: string;
  buy?: { unitId: string; label: string; factor: number; qty: string; inexact?: { exact: number; below: number; above: number } };
}
interface Extra { key: string; description: string; amount: string }

const toMinor = (v: string) => Math.round(Number(v) * 100);
const amountOk = (v: string) => v.trim() !== "" && Number.isFinite(Number(v)) && Number(v) > 0 && /^\d+(\.\d{1,2})?$/.test(v.trim());
const qtyOf = (v: string | undefined) => (v && /^\d+$/.test(v.trim()) ? Number(v) : 0);
const discountOk = (v: string | undefined) => !v?.trim() || (/^\d+(\.\d{1,2})?$/.test(v.trim()) && Number.isFinite(Number(v)));
/** Stock units in `qty` of a unit of `factor`, exactly as the server works it out — or null when not a whole number. */
function stockUnitsOf(qty: number, factor: number): number | null {
  const scaled = BigInt(Math.round(qty * 10_000)) * BigInt(Math.round(factor * 10_000));
  return scaled % 100_000_000n === 0n ? Number(scaled / 100_000_000n) : null;
}
let seq = 0;
const nextKey = () => `l${++seq}`;

/** The choices: materials one by one, ready goods by product (a grid when it has several colours or sizes). */
function choicesOf(overview: StockOverview): Choice[] {
  const of = (key: stockApi.StockGroupKey) => overview.groups.find((g) => g.key === key)?.items ?? [];
  const materials = of("MATERIAL").map((i) => ({ id: i.variantId, label: i.productName, detail: [variantWords(i) !== i.sku && !i.productName.toLowerCase().includes(variantWords(i).toLowerCase()) ? variantWords(i) : null, `${num(i.stock)} ${i.unit} in stock`].filter(Boolean).join(" · "), variants: [i], grid: false }));
  const finished = byProduct(of("FINISHED")).map((p) => ({ id: p.productId, label: p.name, detail: p.items.length > 1 ? `${spreadWords(p.items)} · ${num(p.stock)} in stock` : `${num(p.stock)} in stock`, variants: p.items, grid: p.items.length > 1 }));
  return [...materials, ...finished];
}

/** Most bought first (from the recent purchases), then the rest in name order. */
function byUse(choices: Choice[], purchases: StockPurchase[]): Choice[] {
  const count = new Map<string, number>();
  for (const p of purchases) for (const l of p.lines) count.set(l.variantId, (count.get(l.variantId) ?? 0) + 1);
  const score = (c: Choice) => c.variants.reduce((s, v) => s + (count.get(v.variantId) ?? 0), 0);
  return [...choices].sort((a, b) => score(b) - score(a) || a.label.localeCompare(b.label));
}

/** Splits a total over lines by quantity, in whole paisa; the last paisa go to the largest lines. */
function spread(totalMinor: number, qty: number[]): number[] {
  const all = qty.reduce((s, q) => s + q, 0);
  if (!all) return qty.map(() => 0);
  const out = qty.map((q) => Math.floor((totalMinor * q) / all));
  let left = totalMinor - out.reduce((s, x) => s + x, 0);
  const order = qty.map((q, i) => [q, i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) out[order[k]![1]]! += 1;
  return out;
}

/** Lines to start with (the reorder list): each item at its suggested quantity, and the unit price paid last time. */
export interface BoughtStart {
  supplierName: string | null;
  lines: Array<{ variantId: string; qty: number; lastUnitCost: number | null }>;
}

/** The start lines as form lines: an item's own choice, the sizes of one product together on its grid. */
function startLines(choices: Choice[], start: BoughtStart | undefined): Line[] {
  if (!start) return [];
  const out: Line[] = [];
  for (const s of start.lines) {
    const choice = choices.find((c) => c.variants.some((v) => v.variantId === s.variantId));
    if (!choice) continue;
    const line = out.find((l) => l.choice.id === choice.id);
    if (line) line.qty[s.variantId] = String(s.qty);
    else out.push({ key: nextKey(), choice, qty: { [s.variantId]: String(s.qty) }, amount: "" });
  }
  return out;
}

export function BoughtSheet({ overview, purchases, canOwnerMoney, canEditCatalog, canOrder = false, asPage = false, start, startSupplier, onClose, onSaved }: { overview: StockOverview; purchases: StockPurchase[]; canOwnerMoney: boolean; canEditCatalog: boolean; canOrder?: boolean; /** Stock › Purchases › New purchase: a page with a draft kept on this device, not the quick sheet. */ asPage?: boolean; start?: BoughtStart; /** The supplier to start with (opened from a supplier's page). */ startSupplier?: { id: string; name: string }; onClose: () => void; /** After a purchase is recorded: open it (its page), in place of closing. */ onSaved?: (purchaseId: string) => void }) {
  const qc = useQueryClient();
  // docs/MATERIALS_PURCHASING.md §4: "No, ordered" makes a purchase order that waits on Expected — no stock, no money yet
  const [arrived, setArrived] = useState<"yes" | "ordered">("yes");
  const ordering = arrived === "ordered";
  const [expectedDate, setExpectedDate] = useState("");
  // Blueprint P1.4 (owner decision Q-F): before stock costing is live the purchase is recorded in simple mode — stock in,
  // catalog cost set from it unless unticked, the money kept with the purchase and nothing booked.
  const simple = !overview.costingActive;
  const [updateCatalogCost, setUpdateCatalogCost] = useState(canEditCatalog);
  const formId = useRef(`stock-bought:${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`).current;
  const choices = useMemo(() => byUse(choicesOf(overview), purchases), [overview, purchases]);
  const lastCost = useMemo(() => new Map((start?.lines ?? []).filter((l) => l.lastUnitCost !== null).map((l) => [l.variantId, l.lastUnitCost!])), [start]);
  /** The line's last price per unit, weighted by what is entered now; null unless every entered size has one. */
  const lastEachOf = (l: Line): number | null => {
    const vs = l.choice.variants.filter((v) => qtyOf(l.qty[v.variantId]) > 0);
    if (!vs.length || vs.some((v) => !lastCost.has(v.variantId))) return null;
    const qty = vs.reduce((s, v) => s + qtyOf(l.qty[v.variantId]), 0);
    return vs.reduce((s, v) => s + qtyOf(l.qty[v.variantId]) * lastCost.get(v.variantId)!, 0) / qty;
  };
  const accountsQ = useQuery({ queryKey: financeApi.financeKeys.accounts(), queryFn: financeApi.listFinancialAccounts, retry: (n, e) => !(e instanceof ApiError && e.status === 403) && n < 2 });
  const accounts = (accountsQ.data?.financialAccounts ?? []).filter((a) => a.isActive && PAYING.has(a.kind) && !a.name.endsWith("— own money"));
  const accountsForbidden = accountsQ.error instanceof ApiError && accountsQ.error.status === 403;

  const [lines, setLines] = useState<Line[]>(() => startLines(choices, start));
  const [extras, setExtras] = useState<Extra[]>([]);
  const [query, setQuery] = useState("");
  const [supplier, setSupplier] = useState(startSupplier?.name ?? start?.supplierName ?? "");
  // a supplier picked from the list (null = a typed name: the store's supplier of that name, made on saving when new)
  const [supplierId, setSupplierId] = useState<string | null>(startSupplier?.id ?? null);
  const [date, setDate] = useState(todayLocal());
  const [paidFrom, setPaidFrom] = useState("");
  const [payWay, setPayWay] = useState<PayWay>("full");
  const [partPaid, setPartPaid] = useState("");
  const [useAdvance, setUseAdvance] = useState(false);
  const [advanceUsed, setAdvanceUsed] = useState("");
  const { can } = useCapabilities();
  const [documentTotal, setDocumentTotal] = useState("");
  const [extrasMethod, setExtrasMethod] = useState<"VALUE" | "QUANTITY">("VALUE");
  const [problem, setProblem] = useState<StockProblem | null>(null);
  const [tried, setTried] = useState(false);
  // Last look before anything is written: every colour / size and the total, against the bill (inventory recovery F-c).
  const [reviewing, setReviewing] = useState(false);
  // Blueprint P0.3: a purchase that looks like one already entered is flagged before it is recorded — never refused.
  const [duplicateReason, setDuplicateReason] = useState("");
  // Recorded, and the next page is still opening: the form is finished — it must not warn that the purchase "looks like
  // one already recorded" (its own), nor take a second Confirm, which would record it twice under a new key.
  const [recorded, setRecorded] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);

  // On the page (not the quick sheet) the half-typed purchase is kept on this device as a draft — the server keeps no drafts.
  const [draftNote, setDraftNote] = useState<string | null>(null);
  const restored = useRef(false);
  useEffect(() => {
    if (!asPage || start || startSupplier || restored.current) return;
    restored.current = true;
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const d = JSON.parse(raw) as { lines?: Line[]; extras?: Extra[]; supplier?: string; supplierId?: string | null; date?: string; documentTotal?: string; arrived?: "yes" | "ordered" };
      const known = new Set(choices.map((c) => c.id));
      const keep = (d.lines ?? []).filter((l) => known.has(l.choice.id)).map((l) => ({ ...l, key: nextKey(), choice: choices.find((c) => c.id === l.choice.id)! }));
      if (!keep.length) return;
      setLines(keep);
      setExtras(d.extras ?? []);
      setSupplier(d.supplier ?? "");
      setSupplierId(d.supplierId ?? null);
      if (d.date) setDate(d.date);
      setDocumentTotal(d.documentTotal ?? "");
      if (d.arrived) setArrived(d.arrived);
      setDraftNote("Draft restored from this device");
    } catch { /* no storage: start empty */ }
  }, [asPage, start, startSupplier, choices]);
  useEffect(() => {
    if (!asPage || !restored.current) return;
    try {
      if (!lines.length) return localStorage.removeItem(DRAFT_KEY);
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ lines, extras, supplier, supplierId, date, documentTotal, arrived }));
      setDraftNote("Draft kept on this device");
    } catch { /* storage full or blocked: nothing kept */ }
  }, [asPage, lines, extras, supplier, supplierId, date, documentTotal, arrived]);

  const added = new Set(lines.map((l) => l.choice.id));
  const q = query.trim().toLowerCase();
  const results = (q ? choices.filter((c) => `${c.label} ${c.detail} ${c.variants.map((v) => `${v.sku} ${v.size ?? ""} ${v.color ?? ""}`).join(" ")}`.toLowerCase().includes(q)) : choices).filter((c) => !added.has(c.id)).slice(0, q ? 8 : 6);

  const add = (c: Choice) => {
    setLines((ls) => [...ls, { key: nextKey(), choice: c, qty: {}, amount: "" }]);
    setQuery("");
    setProblem(null);
  };
  const update = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => {
    if (l.key !== key) return l;
    const next = { ...l, ...patch };
    // a typed price keeps the line total in step when the quantity changes
    if (next.price && ("qty" in patch || "buy" in patch) && /^\d+(\.\d{1,2})?$/.test(next.price.trim())) {
      const billQty = next.buy ? Number(next.buy.qty) || 0 : next.choice.variants.reduce((s, v) => s + qtyOf(next.qty[v.variantId]), 0);
      if (billQty > 0) next.amount = String(Math.round(Number(next.price) * billQty * 100) / 100);
    }
    return next;
  }));

  // Each line's quantity arrived, good units (arrived − damaged), goods total and share of the extras, for the per-unit preview.
  const totals = lines.map((l) => {
    const qty = l.choice.variants.reduce((s, v) => s + qtyOf(l.qty[v.variantId]), 0);
    return { qty, good: qty - qtyOf(l.damaged), minor: amountOk(l.amount) ? toMinor(l.amount) : 0 };
  });
  const goodUnits = totals.reduce((s, t) => s + Math.max(0, t.good), 0);
  const goodsMinor = totals.reduce((s, t) => s + t.minor, 0);
  const extrasMinor = extras.reduce((s, e) => s + (amountOk(e.amount) ? toMinor(e.amount) : 0), 0);
  const totalMinor = goodsMinor + extrasMinor;

  // Money given to the picked supplier before the goods came — it can pay for this purchase (booked purchases only).
  const accountQ = useQuery({
    queryKey: purchasingApi.supplierAccountKey(supplierId ?? ""),
    queryFn: () => purchasingApi.getSupplierAccount(supplierId!),
    enabled: Boolean(supplierId) && !simple && !ordering && can("ap.view"),
    retry: false,
  });
  const advanceMinor = Math.round((accountQ.data?.advances ?? []).reduce((s, a) => s + a.unallocated, 0) * 100);
  // what is still open on their bills (and from before the books started) — the bills themselves, so it is right the
  // moment a purchase is saved, before its entry is posted to the ledger
  const owedBeforeMinor = accountQ.data ? Math.round((accountQ.data.openBills.reduce((s, b) => s + b.outstanding, 0) + (accountQ.data.openingDue?.outstanding ?? 0)) * 100) : null;
  const advanceOn = useAdvance && advanceMinor > 0 && Boolean(supplierId) && !simple;
  const fromAdvanceMinor = advanceOn ? (advanceUsed.trim() ? (moneyOk(advanceUsed) ? toMinor(advanceUsed) : 0) : Math.min(advanceMinor, goodsMinor)) : 0;
  const advanceError = !advanceOn || !advanceUsed.trim() ? null
    : !moneyOk(advanceUsed) || !fromAdvanceMinor ? "An amount like 500 or 500.50"
    : fromAdvanceMinor > advanceMinor ? `Only ${formatPrice(advanceMinor / 100)} is left of the advance`
    : fromAdvanceMinor > goodsMinor ? "More than the goods cost" : null;
  const leftAfterAdvance = Math.max(0, goodsMinor - fromAdvanceMinor);
  const paidNowMinor = payWay === "full" ? leftAfterAdvance : payWay === "part" && moneyOk(partPaid) ? toMinor(partPaid) : 0;
  const partError = payWay !== "part" ? null
    : !moneyOk(partPaid) || !toMinor(partPaid) ? "Enter what you paid the supplier today"
    : toMinor(partPaid) >= leftAfterAdvance && leftAfterAdvance > 0 ? `That is all of it — choose “Paid in full”, or enter less than ${formatPrice(leftAfterAdvance / 100)}`
    : toMinor(partPaid) > leftAfterAdvance ? "More than is left to pay" : null;
  /** What leaves the account today: the part of the goods paid now, and the extra costs (always paid as they happen). */
  const payingMinor = paidNowMinor + extrasMinor;
  const stillToPayMinor = Math.max(0, goodsMinor - fromAdvanceMinor - paidNowMinor);
  const needsPayer = payingMinor > 0;
  // the "Paid from" field stays until it is certain no money leaves today (pay later, or the advance covers the goods)
  const payerShown = extrasMinor > 0 || !(payWay === "later" || (advanceOn && goodsMinor > 0 && paidNowMinor === 0));

  const lineErrors = lines.map((l, i) => {
    const unit = l.choice.variants[0]!.unit;
    if (l.buy?.inexact) return `${l.buy.qty} ${l.buy.label} = ${l.buy.inexact.exact.toLocaleString("en-US", { maximumFractionDigits: 4 })} ${unit}. Stock is counted in whole ${unit} — enter ${num(l.buy.inexact.below)} or ${num(l.buy.inexact.above)} ${unit} instead.`;
    if (!totals[i]!.qty) return l.choice.grid ? "Enter how many of at least one colour and size" : "Enter how many";
    if (l.damaged?.trim() && !/^\d+$/.test(l.damaged.trim())) return "Damaged: a whole number";
    if (totals[i]!.good < 1) return "At least one must have arrived in good condition";
    if (!amountOk(l.amount)) return "Enter what you paid for these, in all";
    if (!discountOk(l.discount)) return "Discount: an amount like 40 or 40.50";
    if (totals[i]!.minor < totals[i]!.good) return "The total is too small for that many";
    return null;
  });
  const extraErrors = extras.map((e) => (!e.description.trim() ? "Say what it was" : !amountOk(e.amount) ? "Enter the amount" : null));
  const supplierError = supplier.trim().length === 1 ? "At least 2 letters" : null;
  const account = accounts.find((a) => a.id === paidFrom);
  // nothing is paid from the account in simple mode, so its balance isn't checked
  const shortOf = !simple && needsPayer && account && NO_OVERDRAFT.has(account.kind) && account.currentBalance * 100 < payingMinor ? account : null;
  // the bill counts what was bought — litres, dozens — so a line entered that way counts in its own unit here
  const unitsEntered = lines.reduce((s, l, i) => s + (l.buy ? Number(l.buy.qty) || 0 : totals[i]!.qty), 0);
  const documentUnits = /^\d+(\.\d{1,4})?$/.test(documentTotal.trim()) ? Number(documentTotal) : 0;
  // asked when the store wants it (Settings › Orders & delivery › Buying): by default only when there is something to add up
  const numbersEntered = lines.reduce((s, l) => s + l.choice.variants.filter((v) => qtyOf(l.qty[v.variantId]) > 0).length, 0);
  const unitsNeeded = billUnitsNeeded(overview.billUnitsCheck, numbersEntered);
  const unitsShown = unitsNeeded || overview.billUnitsCheck === "OFF";
  const unitsTyped = unitsShown && documentTotal.trim() !== "";
  const documentError = !unitsTyped
    ? unitsNeeded ? "Enter the total units printed on the bill or receipt" : null
    : !documentUnits ? "A number like 20"
    : lines.length && Math.abs(documentUnits - unitsEntered) > 1e-6 ? `The items add up to ${num(unitsEntered)}, the bill says ${num(documentUnits)} — check each line` : null;
  const unitsMatch = unitsTyped && !documentError && numbersEntered > 0;
  const valid = lines.length > 0 && lineErrors.every((e) => !e) && (ordering || extraErrors.every((e) => !e)) && !supplierError && !documentError && (ordering || ((!needsPayer || Boolean(paidFrom)) && !partError && !advanceError)) && date <= todayLocal()
    && (!ordering || !expectedDate || expectedDate >= date) && (!ordering || lines.every((l) => !qtyOf(l.damaged)));
  // what will be received, one row per colour / size — shown before saving
  const arriving = lines.flatMap((l) => l.choice.variants.filter((v) => qtyOf(l.qty[v.variantId]) > 0).map((v) => ({
    id: v.variantId,
    label: l.choice.grid ? `${l.choice.label} · ${[colorOf(v), sizeOf(v)].filter(Boolean).join(" ") || v.sku}` : l.choice.label,
    qty: qtyOf(l.qty[v.variantId]) - (l.choice.grid ? 0 : qtyOf(l.damaged)),
    damaged: l.choice.grid ? 0 : qtyOf(l.damaged),
    unit: l.choice.grid ? "pcs" : v.unit,
  })));

  const body = (): stockApi.PurchaseBody => ({
    date,
    ...(unitsTyped ? { documentTotal: documentUnits } : {}),
    ...(supplierId ? { supplierId } : {}),
    supplierName: supplier.trim() || null,
    lines: lines.flatMap((l, i) => {
      const vs = l.choice.variants.filter((v) => qtyOf(l.qty[v.variantId]) > 0);
      const amounts = spread(totals[i]!.minor, vs.map((v) => qtyOf(l.qty[v.variantId])));
      const discountMinor = l.discount?.trim() ? toMinor(l.discount) : 0;
      const discounts = spread(discountMinor, vs.map((v) => qtyOf(l.qty[v.variantId])));
      return vs.map((v, k) => ({
        variantId: v.variantId,
        // bought in a purchase unit: the server converts (and refuses a fraction of a stock unit)
        ...(l.buy ? { purchaseUnitId: l.buy.unitId, purchaseQty: Number(l.buy.qty) } : { quantity: qtyOf(l.qty[v.variantId]) }),
        amount: amounts[k]! / 100,
        ...(discountMinor ? { discount: discounts[k]! / 100 } : {}),
        ...(!l.choice.grid && qtyOf(l.damaged) ? { damaged: qtyOf(l.damaged) } : {}),
      }));
    }),
    extras: extras.map((e) => ({ description: e.description.trim(), amount: Number(e.amount) })),
    ...(extras.length ? { extrasMethod } : {}),
    // the usual purchase (all paid today, no advance) is sent as it always was; the rest say how much is paid now
    ...(needsPayer ? { paidFrom: paidFrom === OWNER ? { ownerPocket: true, funding: "CAPITAL" } : paidFrom === OWNER_REPAY ? { ownerPocket: true, funding: "REIMBURSE" } : { financialAccountId: paidFrom } } : {}),
    ...(payWay !== "full" || fromAdvanceMinor ? { paidNow: paidNowMinor / 100 } : {}),
    ...(fromAdvanceMinor ? { fromAdvance: fromAdvanceMinor / 100 } : {}),
    duplicateReason: duplicateReason.trim() || null,
    ...(simple ? { updateCatalogCost } : {}),
  });
  // quantities in stock units (a line bought in litres sends what it converts to) — for the "already in stock" check
  const goodsLines = () => lines.flatMap((l, i) => {
    const vs = l.choice.variants.filter((v) => qtyOf(l.qty[v.variantId]) > 0);
    const amounts = spread(totals[i]!.minor, vs.map((v) => qtyOf(l.qty[v.variantId])));
    return vs.map((v, k) => ({ variantId: v.variantId, amount: amounts[k]! / 100, quantity: qtyOf(l.qty[v.variantId]) }));
  });
  const duplicatesQ = useQuery({
    queryKey: ["stock-hub", "duplicate-check", supplier.trim(), date, JSON.stringify(reviewing ? goodsLines() : [])],
    queryFn: () => stockApi.checkPurchaseDuplicates({ supplierName: supplier.trim() || null, date, lines: goodsLines() }),
    enabled: reviewing && !recorded,
    // a warning, never a gate: when the check itself fails the purchase can still be recorded
    retry: false,
  });
  const duplicates = recorded ? [] : duplicatesQ.data?.matches ?? [];

  const save = useMutation({
    mutationFn: async (): Promise<{ text: string; purchaseId?: string }> => {
      const b = body();
      if (ordering) {
        const o: stockApi.OrderBody = { date: b.date, supplierName: b.supplierName, ...(b.documentTotal ? { documentTotal: b.documentTotal } : {}), expectedDate: expectedDate || null, lines: b.lines };
        const r = await stockApi.recordStockOrder(o, idempotencyKeyFor(formId, o));
        return { text: r.replayed ? "Already ordered — nothing was added twice" : `Ordered (${r.order.number}) — it waits under Expected deliveries${r.order.status === "SUBMITTED" ? " until an approver approves it" : ""}` };
      }
      // One key per open form: a retry of the same purchase replays it; a changed purchase is a new one.
      const r = await stockApi.recordStockPurchase(b, idempotencyKeyFor(formId, b));
      return { purchaseId: r.purchase.id, text: r.replayed ? "Already recorded — nothing was added twice" : r.purchase.mode === "SIMPLE" ? "Purchase recorded — the stock is in; the money goes into the books when they start" : `Purchase recorded${r.purchase.receipt?.number ? ` (${r.purchase.receipt.number})` : ""}` };
    },
    onSuccess: (r) => {
      setRecorded(true);
      settleIdempotencyKey(formId);
      if (asPage) try { localStorage.removeItem(DRAFT_KEY); } catch { /* nothing kept */ }
      toast.success(r.text);
      void qc.invalidateQueries({ queryKey: stockApi.stockKeys.all });
      void qc.invalidateQueries({ queryKey: ["finance"] });
      if (r.purchaseId && onSaved) onSaved(r.purchaseId);
      else onClose();
    },
    onError: (e) => {
      const p = stockApi.describeStockError(e, "The purchase couldn't be recorded");
      const partial = !p.code || !stockApi.CHECKED_BEFORE_WRITING.has(p.code);
      setProblem(partial && !(e instanceof ApiError && e.status === 400) ? { ...p, detail: `${p.detail} If part of it was saved, it shows at the top of Stock with a Finish button.` } : p);
      setReviewing(false);
      void qc.invalidateQueries({ queryKey: stockApi.stockKeys.all });
      requestAnimationFrame(() => errorRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    },
  });

  // Typed work isn't lost to a stray Escape, the close button or Cancel: those ask first.
  const dirty = lines.length > 0 || extras.some((e) => e.description.trim() || e.amount.trim()) || supplier.trim() !== "" || documentTotal.trim() !== "";
  const guard = useDiscardGuard(dirty, onClose, "Discard this purchase?");

  const submit = () => {
    if (recorded || save.isPending) return;
    setTried(true);
    if (valid && reviewing) return save.mutate();
    if (valid) {
      setProblem(null);
      return setReviewing(true);
    }
    // take the owner to the first thing to fix (in page order: a line, the search when nothing is added, an extra, who paid)
    requestAnimationFrame(() => {
      const form = document.getElementById("stock-bought-form");
      const sel = lines.length ? "[data-testid=bought-line]:has([role=alert]) input, [aria-invalid=true]" : "[data-testid=bought-search]";
      form?.querySelector<HTMLElement>(sel)?.focus();
    });
  };

  const title = ordering ? "Ordered goods" : "Record purchase";
  const description = ordering ? "What you ordered and its price. Stock goes up when it arrives." : "What arrived, what you paid and who paid it — one item or many.";
  const footer = guard.prompt ?? (
    <>
      <p className="mr-auto self-center text-sm text-fg-muted max-sm:order-last" aria-live="polite"><UiText>Total</UiText> <span className="font-semibold tabular-nums text-fg">{formatPrice(totalMinor / 100)}</span></p>
      {reviewing
        ? <Button type="button" variant="outline" onClick={() => setReviewing(false)} disabled={save.isPending || recorded} data-testid="bought-edit">Edit</Button>
        : <Button type="button" variant="outline" onClick={guard.requestClose}>Cancel</Button>}
      <Button type="submit" form="stock-bought-form" loading={save.isPending || recorded} disabled={recorded} data-testid="bought-save">{recorded ? "Recorded — opening it" : reviewing ? (ordering ? "Confirm order" : "Confirm and record") : ordering ? "Review order" : "Review purchase"}</Button>
    </>
  );
  // the other way in: pieces counted on the phone. Offered while the form is empty, so nothing typed is left behind.
  const offerCount = !dirty && !ordering && !reviewing && can("inventory.adjust");
  const content = (
      <form id="stock-bought-form" className="space-y-6 max-sm:space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
        {problem && <div ref={errorRef}><ProblemAlert problem={problem} /></div>}
        {offerCount && (
          <p className="text-sm text-fg-muted" data-testid="bought-count-instead">
            <UiText>Many sizes, or no price yet?</UiText> <Link href="/admin/stock/goods-in?start=1" className="font-medium text-accent underline-offset-4 hover:underline"><UiText>Count the delivery instead</UiText></Link>
          </p>
        )}
        {canOrder && !simple && !reviewing && (
          <div className="space-y-1.5">
            <p className="ui-label" aria-hidden="true"><UiText>Has it arrived?</UiText></p>
            <SegmentedControl<"yes" | "ordered"> aria-label="Has it arrived?" size="md" value={arrived} onChange={(v) => setArrived(v)} options={[{ value: "yes", label: "Yes, it's here", testId: "bought-arrived-yes" }, { value: "ordered", label: "No, ordered", testId: "bought-arrived-ordered" }]} />
          </div>
        )}
        {simple && (
          <div data-testid="bought-simple">
            <Alert variant="info" title="Stock costing hasn't started on this store">
              <UiText>The goods go into stock now. What you paid is kept with the purchase and goes into the books when they start — no bill or payment is made today.</UiText>
            </Alert>
          </div>
        )}

        {reviewing && (
          <section aria-labelledby="bought-review" className="space-y-3" data-testid="bought-review">
            <div>
              <h3 id="bought-review" className="text-sm font-medium text-fg"><UiText>Check against the bill</UiText></h3>
              <p className="text-sm text-fg-muted"><UiText>This is what goes into stock. Edit if any size is wrong.</UiText></p>
            </div>
            <Table data-no-stack="" className="w-full text-sm">
              <caption className="sr-only"><UiText>Units arriving per item</UiText></caption>
              <thead>
                <tr><th scope="col" className="text-left font-medium text-fg-muted"><UiText>Item</UiText></th><th scope="col" className="text-right font-medium text-fg-muted"><UiText>Units</UiText></th></tr>
              </thead>
              <tbody>
                {arriving.map((a) => (
                  <tr key={a.id} data-testid="bought-review-row">
                    <td className="py-1.5 pr-3 text-fg">{a.label}{a.damaged > 0 && <span className="block text-xs text-fg-muted">{num(a.damaged)} {a.unit} damaged — not put in stock</span>}</td>
                    <td className="py-1.5 text-right tabular-nums text-fg">{num(a.qty)} {a.unit}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-line-subtle">
                  <th scope="row" className="pt-2 text-left font-medium text-fg">{unitsTyped ? "On the bill · matches" : "In all"}</th>
                  <td className="pt-2 text-right font-semibold tabular-nums text-fg" data-testid="bought-review-total">{num(unitsEntered)}</td>
                </tr>
              </tfoot>
            </Table>
            {duplicates.length > 0 && (
              <Alert variant="warning" title="This looks like a purchase already recorded" className="mt-3">
                <ul className="mt-1 space-y-0.5" data-testid="bought-duplicates">
                  {duplicates.map((d) => (
                    <li key={d.kind === "STOCK_ADDED" ? "stock-added" : d.receiptId}>
                      {d.kind === "STOCK_ADDED"
                        ? <>{d.number}, last on {d.receiptDate} ({Math.round(d.itemOverlap * 100)}% of these items) — by a count, an import or a restock. If that was this batch, don&apos;t record it again.</>
                        : <>{d.number} on {d.receiptDate} · {formatPrice(d.total)} · {Math.round(d.itemOverlap * 100)}% of the same items</>}
                    </li>
                  ))}
                </ul>
                <p className="mt-2"><UiText>Record it only if these goods really arrived again.</UiText></p>
                <Field htmlFor="bought-duplicate-reason" label="Why it is not a duplicate (optional)" className="mt-2 text-fg">
                  <Textarea id="bought-duplicate-reason" rows={2} maxLength={500} value={duplicateReason} onChange={(e) => setDuplicateReason(e.target.value)} />
                </Field>
              </Alert>
            )}
          </section>
        )}

        <div className={cn("space-y-6 max-sm:space-y-4", reviewing && "hidden")}>
        <section aria-labelledby="bought-items" className="space-y-3">
          <h3 id="bought-items" className="text-sm font-medium text-fg"><UiText>Items</UiText></h3>
          {lines.map((l, i) => (
            <BoughtLine
              key={l.key}
              line={l}
              qty={totals[i]!.qty}
              minor={totals[i]!.minor}
              good={totals[i]!.good}
              extrasShare={extrasMethod === "QUANTITY" ? (goodUnits ? (extrasMinor * Math.max(0, totals[i]!.good)) / goodUnits : 0) : goodsMinor ? (extrasMinor * totals[i]!.minor) / goodsMinor : 0}
              lastEach={lastEachOf(l)}
              ordering={ordering}
              error={tried ? lineErrors[i] : null}
              onChange={(patch) => update(l.key, patch)}
              onRemove={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
            />
          ))}
          <div className="space-y-2">
            <SearchInput value={query} onChange={setQuery} placeholder={lines.length ? "Add another item…" : "Find an item: oil, bottle, box, cap…"} aria-label="Find an item to add" data-testid="bought-search" />
            {tried && !lines.length && <p className="ui-field-error"><UiText>Add at least one item</UiText></p>}
            {!q && results.length > 0 && <p className="text-xs text-fg-muted"><UiText>{purchases.length ? "Bought most often" : "Items"}</UiText></p>}
            <ul className={cn("flex flex-wrap gap-2", q && "flex-col gap-0 divide-y divide-line-subtle rounded-xl border border-line-subtle")} data-testid="bought-choices">
              {results.map((c) => (
                <li key={c.id} className={q ? undefined : "max-w-full"}>
                  <button
                    type="button"
                    onClick={() => add(c)}
                    className={cn(
                      "flex min-h-11 w-full items-center gap-2 text-left text-sm transition-colors duration-fast",
                      q ? "justify-between px-3 py-2 hover:bg-accent/[0.03]" : "max-w-full rounded-full border border-line px-3.5 py-1.5 hover:border-line-strong hover:bg-surface",
                    )}
                  >
                    <span className="min-w-0 truncate"><span className="text-fg">{c.label}</span>{q && <span className="block truncate text-xs text-fg-muted">{c.detail}</span>}</span>
                    <Plus aria-hidden="true" className="h-4 w-4 shrink-0 text-fg-subtle" />
                  </button>
                </li>
              ))}
              {q && results.length === 0 && <li className="px-3 py-3 text-sm text-fg-muted">Nothing matches &ldquo;{query}&rdquo;. New items are added under Materials or Products first.</li>}
            </ul>
          </div>
          {unitsShown && lines.length > 0 && (
          <Field
            htmlFor="bought-document-total"
            label={unitsNeeded ? "Units on the bill" : "Units on the bill (optional)"}
            required={unitsNeeded}
            hint={documentError && (tried || unitsTyped) ? undefined
              : unitsMatch ? <span className="inline-flex items-center gap-1 text-success-fg" data-testid="bought-units-match"><Check size={14} aria-hidden="true" /> <UiText>The items add up to the bill.</UiText></span>
              : `Typed from the supplier's bill, as it counts them (10 litre = 10). The items above add up to ${num(unitsEntered)}.`}
            error={tried || (unitsTyped && numbersEntered > 0) ? documentError : undefined}
          >
            <Input id="bought-document-total" inputMode="decimal" className="tabular-nums sm:max-w-40" value={documentTotal} onChange={(e) => setDocumentTotal(e.target.value)} data-testid="bought-document-total" />
          </Field>
          )}
        </section>

        <section aria-labelledby="bought-extras" className={cn("space-y-3", ordering && "hidden")}>
          <div className="flex items-center justify-between gap-3">
            <h3 id="bought-extras" className="text-sm font-medium text-fg"><UiText>Extra costs</UiText> <span className="font-normal text-fg-muted"><UiText>(transport, customs…)</UiText></span></h3>
            <Button type="button" variant="ghost" size="sm" onClick={() => setExtras((x) => [...x, { key: nextKey(), description: "", amount: "" }])} data-testid="bought-add-extra"><Plus className="h-4 w-4" aria-hidden="true" /> Add</Button>
          </div>
          {extras.length === 0 ? (
            <p className="text-sm text-fg-muted"><UiText>None. An extra cost is spread over the items, so their cost per unit includes it.</UiText></p>
          ) : (
            <>
            {extras.map((x, i) => (
              <div key={x.key} className="grid grid-cols-[minmax(0,1fr)_7.5rem_2rem] items-start gap-2">
                <Field htmlFor={`bx-d-${x.key}`} label={<span className="sr-only"><UiText>What it was</UiText></span>} error={tried && extraErrors[i] === "Say what it was" ? extraErrors[i] : undefined}>
                  <Input id={`bx-d-${x.key}`} value={x.description} placeholder="e.g. Transport…" autoComplete="off" maxLength={120} onChange={(e) => setExtras((xs) => xs.map((y) => (y.key === x.key ? { ...y, description: e.target.value } : y)))} />
                </Field>
                <Field htmlFor={`bx-a-${x.key}`} label={<span className="sr-only">Amount ({storeCurrencySymbol()})</span>} error={tried && extraErrors[i] === "Enter the amount" ? "Amount" : undefined}>
                  <Input id={`bx-a-${x.key}`} inputMode="decimal" className="text-right tabular-nums" value={x.amount} placeholder={storeCurrencySymbol()} onChange={(e) => setExtras((xs) => xs.map((y) => (y.key === x.key ? { ...y, amount: e.target.value } : y)))} />
                </Field>
                <IconButton aria-label="Remove this extra cost" size="sm" className="mt-1" onClick={() => setExtras((xs) => xs.filter((y) => y.key !== x.key))}><X size={16} /></IconButton>
              </div>
            ))}
            {lines.length > 1 && (
              <Field htmlFor="bought-extras-method" label="Share it out" hint={extrasMethod === "VALUE" ? "Dearer items carry more of it." : "Every unit carries the same — fair for transport of bulky, cheap items."}>
                <Select id="bought-extras-method" value={extrasMethod} onChange={(e) => setExtrasMethod(e.target.value as "VALUE" | "QUANTITY")} className="sm:max-w-60" data-testid="bought-extras-method">
                  <option value="VALUE"><UiText>By what each item cost</UiText></option>
                  <option value="QUANTITY"><UiText>By how many units</UiText></option>
                </Select>
              </Field>
            )}
            </>
          )}
        </section>

        <section aria-labelledby="bought-who" className="grid gap-3 sm:grid-cols-2">
          <h3 id="bought-who" className="sr-only"><UiText>Supplier, date and payment</UiText></h3>
          <Field
            htmlFor="bought-supplier"
            label="Bought from"
            hint={!supplier.trim() ? `Leave empty for “${DEFAULT_SUPPLIER}”`
              : supplierId && owedBeforeMinor !== null && owedBeforeMinor > 0 ? `You still owe them ${formatPrice(owedBeforeMinor / 100)} from before.`
              : !supplierId && supplier.trim().length >= 2 ? "Not in your suppliers yet — saved as a new supplier with this purchase." : undefined}
            error={tried ? supplierError : undefined}
          >
            <SupplierPicker id="bought-supplier" value={{ id: supplierId, name: supplier }} placeholder={DEFAULT_SUPPLIER} canCreate={can("suppliers.manage")} showDues={can("ap.view")}
              onChange={(s) => { setSupplier(s.name); setSupplierId(s.id); if (s.id !== supplierId) { setUseAdvance(false); setAdvanceUsed(""); } }} />
          </Field>
          <Field htmlFor="bought-date" label="Date">
            <Input id="bought-date" type="date" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} />
          </Field>
          {ordering && (
            <Field htmlFor="bought-expected" label="Expected by" hint="Optional." error={tried && expectedDate && expectedDate < date ? "After the order date" : undefined}>
              <Input id="bought-expected" type="date" value={expectedDate} min={date} onChange={(e) => setExpectedDate(e.target.value)} data-testid="bought-expected" />
            </Field>
          )}
          {!ordering && (
            <div className="space-y-3 sm:col-span-2" data-testid="bought-payment">
              <div>
                <p id="bought-pay-label" className="mb-1.5 text-sm font-medium text-fg"><UiText>How are you paying?</UiText></p>
                <SegmentedControl<PayWay> aria-label="How are you paying?" size="md" className="max-sm:w-full" value={payWay} onChange={(v) => { setPayWay(v); setProblem(null); }} options={PAY_WAYS} />
              </div>
              {advanceMinor > 0 && supplierId && !simple && (
                <div className="ui-inset bg-surface-muted p-3" data-testid="bought-advance">
                  <label className="flex items-start gap-2.5 text-sm text-fg">
                    <Checkbox className="mt-0.5" checked={useAdvance} onChange={(e) => setUseAdvance(e.target.checked)} data-testid="bought-use-advance" />
                    <span>
                      Use the advance you gave {supplier.trim()}
                      <span className="block text-xs text-fg-muted tabular-nums">{formatPrice(advanceMinor / 100)} paid before the goods came and not used yet.</span>
                    </span>
                  </label>
                  {useAdvance && (
                    <Field htmlFor="bought-advance-used" label="From the advance" className="mt-3 sm:max-w-56" error={tried ? advanceError : undefined}>
                      <Input id="bought-advance-used" inputMode="decimal" className="tabular-nums" leading={storeCurrencySymbol()} placeholder={String(Math.min(advanceMinor, goodsMinor) / 100)} value={advanceUsed} onChange={(e) => setAdvanceUsed(e.target.value)} data-testid="bought-advance-used" />
                    </Field>
                  )}
                </div>
              )}
              {payWay === "part" && (
                <Field htmlFor="bought-part-paid" label="Paid to the supplier today" required className="sm:max-w-56" hint={extrasMinor > 0 ? "For the goods only — the extra costs are paid today as well." : undefined} error={tried ? partError : undefined}>
                  <Input id="bought-part-paid" inputMode="decimal" className="tabular-nums" leading={storeCurrencySymbol()} value={partPaid} onChange={(e) => setPartPaid(e.target.value)} data-testid="bought-part-paid" />
                </Field>
              )}
              <dl className="ui-inset grid grid-cols-3 gap-2 p-3 text-sm max-sm:grid-cols-1 max-sm:gap-1.5" data-testid="bought-pay-summary" aria-live="polite">
                <div className="flex justify-between gap-2 sm:block"><dt className="text-xs text-fg-muted"><UiText>Purchase total</UiText></dt><dd className="font-medium tabular-nums text-fg">{formatPrice(totalMinor / 100)}</dd></div>
                <div className="flex justify-between gap-2 sm:block"><dt className="text-xs text-fg-muted"><UiText>{fromAdvanceMinor ? "Paid today + advance" : "Paid today"}</UiText></dt><dd className="font-medium tabular-nums text-fg">{formatPrice((payingMinor + fromAdvanceMinor) / 100)}</dd></div>
                <div className="flex justify-between gap-2 sm:block"><dt className="text-xs text-fg-muted"><UiText>Still to pay</UiText></dt><dd className={cn("font-semibold tabular-nums", stillToPayMinor > 0 ? "text-warning-fg" : "text-fg")} data-testid="bought-still-to-pay">{formatPrice(stillToPayMinor / 100)}</dd></div>
              </dl>
              {payWay === "later" && extrasMinor > 0 && <p className="text-xs text-fg-muted">The extra costs ({formatPrice(extrasMinor / 100)}) are paid today — choose who paid them below.</p>}
            </div>
          )}
          <Field
            htmlFor="bought-paid-from"
            label={payWay === "later" && extrasMinor > 0 ? "Extra costs paid from" : "Paid from"}
            required
            className={cn("sm:col-span-2", (ordering || !payerShown) && "hidden")}
            error={tried && needsPayer && !paidFrom ? "Choose who paid" : undefined}
            hint={
              shortOf ? <span className="text-warning-fg">{shortOf.name} holds {formatPrice(shortOf.currentBalance)}; this needs {formatPrice(payingMinor / 100)}.</span>
                : simple && paidFrom ? "Kept with the purchase — nothing is booked until the books start."
                : paidFrom === OWNER ? "Booked as money the owner put in, then paid to the supplier."
                : paidFrom === OWNER_REPAY ? "Booked as owed back to the owner, then paid to the supplier. It shows in Money until it is repaid."
                : accountsForbidden ? (canOwnerMoney ? "Your role can't see the money accounts — only the owner's own money is listed." : "Your role can't see the money accounts. Ask the owner to record this purchase.")
                : accountsQ.isError ? "The money accounts couldn't be loaded." : undefined
            }
          >
            <Select id="bought-paid-from" value={paidFrom} onChange={(e) => setPaidFrom(e.target.value)} disabled={accountsQ.isLoading} data-testid="bought-paid-from">
              <option value=""><UiText>{accountsQ.isLoading ? "Loading…" : "Choose…"}</UiText></option>
              {canOwnerMoney && <option value={OWNER_REPAY}><UiText>Owner&apos;s own money — to repay later</UiText></option>}
              {canOwnerMoney && <option value={OWNER}><UiText>Owner&apos;s own money — put in as capital</UiText></option>}
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({formatPrice(a.currentBalance)})</option>)}
            </Select>
          </Field>
          {simple && (
            <div className="sm:col-span-2">
              <label className="flex items-start gap-2.5 text-sm text-fg">
                <Checkbox className="mt-0.5" checked={updateCatalogCost} disabled={!canEditCatalog} onChange={(e) => setUpdateCatalogCost(e.target.checked)} data-testid="bought-catalog-cost" />
                <span>
                  <UiText>Set each item&apos;s catalog cost from this purchase</UiText>
                  <span className="block text-xs text-fg-muted"><UiText>{canEditCatalog ? "What you paid per unit, with the extras shared by value. Margins use it until costing starts." : "Your role can't edit products, so catalog costs stay as they are."}</UiText></span>
                </span>
              </label>
            </div>
          )}
        </section>
        </div>
      </form>
  );
  // Stock › Purchases › New purchase: the same form as a page, its actions in a bar pinned to the bottom
  if (asPage) {
    return (
      <div className="space-y-5" data-testid="purchase-page">
        <div className="max-w-4xl">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-fg sm:leading-10"><UiText>{title}</UiText></h1>
            <p className="mt-0.5 text-sm text-fg-muted"><UiText>{description}</UiText></p>
          </div>
          {draftNote && <p className="mt-1 text-xs text-fg-subtle" data-testid="purchase-draft-note">{draftNote}</p>}
        </div>
        <div className="max-w-4xl">{content}</div>
        <div className="sticky bottom-[var(--call-bar-h,0px)] z-10 -mx-4 flex flex-wrap items-center justify-end gap-2 border-t border-line-subtle bg-surface px-4 py-3 sm:mx-0 sm:max-w-4xl sm:rounded-xl sm:border">{footer}</div>
      </div>
    );
  }
  return (
    <Modal open onClose={guard.requestClose} title={title} description={description} widthClassName="max-w-3xl" footer={footer}>
      {content}
    </Modal>
  );
}

/** How many, in the stock unit or one of the material's purchase units (litre, dozen): the stock quantity is the bought
 * quantity × the unit's size, shown under the field — a result that isn't a whole stock unit is flagged, never rounded. */
function BuyUnitQty({ line, unit, id, onChange }: { line: Line; unit: string; id: string; onChange: (p: Partial<Line>) => void }) {
  const v0 = line.choice.variants[0]!;
  const units = v0.purchaseUnits;
  const chosen = line.buy?.label ?? unit;
  const toStock = (label: string, raw: string): Partial<Line> => {
    const u = units.find((x) => x.label === label);
    if (!u) return { buy: undefined, qty: { [v0.variantId]: raw } };
    const n = Number(raw);
    const valid = /^\d+(\.\d{1,4})?$/.test(raw.trim()) && n > 0;
    const whole = valid ? stockUnitsOf(n, u.factor) : null;
    const exact = Math.round(n * u.factor * 10_000) / 10_000;
    const inexact = valid && whole === null ? { exact, below: Math.floor(exact), above: Math.ceil(exact) } : undefined;
    return { buy: { unitId: u.id, label: u.label, factor: u.factor, qty: raw, inexact }, qty: { [v0.variantId]: whole === null ? "" : String(whole) } };
  };
  const shown = line.buy ? line.buy.qty : line.qty[v0.variantId] ?? "";
  const stockQty = qtyOf(line.qty[v0.variantId]);
  return (
    <div className="min-w-0">
      <div className="flex items-end gap-2">
        <Field htmlFor={`${id}-q`} label="How many" className="min-w-0 flex-1">
          <Input id={`${id}-q`} inputMode="decimal" className="tabular-nums" value={shown} onChange={(e) => onChange(toStock(chosen, e.target.value))} data-testid="bought-qty" />
        </Field>
        <Select aria-label="Bought as" value={chosen} onChange={(e) => onChange(toStock(e.target.value, shown))} className="w-auto" data-testid="bought-unit">
          <option value={unit}>{unit}</option>
          {units.map((u) => <option key={u.label} value={u.label}>{u.label}</option>)}
        </Select>
      </div>
      {line.buy && <p className="mt-1 text-xs text-fg-muted tabular-nums" data-testid="bought-into-stock">{stockQty ? `= ${num(stockQty)} ${unit} into stock` : `1 ${line.buy.label} = ${line.buy.factor.toLocaleString("en-US", { maximumFractionDigits: 4 })} ${unit}`}</p>}
    </div>
  );
}

/** A unit price this much above the last one is worth a second look (a typo, or a real rise) — never a block. */
const PRICE_JUMP = 0.2;

function BoughtLine({ line, qty, good, minor, extrasShare, lastEach, ordering, error, onChange, onRemove }: { line: Line; qty: number; good: number; minor: number; extrasShare: number; lastEach: number | null; ordering: boolean; error: string | null | undefined; onChange: (p: Partial<Line>) => void; onRemove: () => void }) {
  const { choice } = line;
  const v0 = choice.variants[0]!;
  const unit = choice.grid ? "pcs" : v0.unit;
  // what a good unit cost: broken ones arrived but aren't stocked, so the good ones carry the line total
  const each = qty && good > 0 && minor ? minor / 100 / good : null;
  const jump = each !== null && lastEach ? each / lastEach - 1 : null;
  const withExtras = good > 0 && minor && extrasShare ? (minor + extrasShare) / 100 / good : null;
  const [more, setMore] = useState(Boolean(line.discount?.trim() || line.damaged?.trim()));
  const per = unit === "pcs" ? "each" : `per ${unit}`;
  const id = `bl-${line.key}`;
  // the price is typed per unit as the bill shows it (a bundle, a litre); the line total follows (and typing a total clears it)
  const billQty = line.buy ? Number(line.buy.qty) || 0 : qty;
  const billUnit = line.buy?.label ?? unit;
  const onPrice = (raw: string) => {
    const p = Number(raw);
    const ok = /^\d+(\.\d{1,2})?$/.test(raw.trim()) && billQty > 0;
    onChange({ price: raw, amount: ok ? String(Math.round(p * billQty * 100) / 100) : line.amount });
  };
  return (
    <div className="ui-inset p-3 sm:p-4" data-testid="bought-line">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-base font-medium text-fg">{choice.label}{!choice.grid && variantWords(v0) !== v0.sku && !choice.label.toLowerCase().includes(variantWords(v0).toLowerCase()) && <span className="font-normal text-fg-muted"> · {variantWords(v0)}</span>}</p>
        <IconButton aria-label={`Remove ${choice.label}`} size="sm" className="-mr-1 -mt-1" onClick={onRemove}><X size={16} /></IconButton>
      </div>
      {choice.grid && <QtyGrid line={line} onChange={onChange} />}
      <div className={cn("mt-3 grid grid-cols-2 gap-3 sm:items-end", v0.purchaseUnits.length && !choice.grid ? "sm:grid-cols-[13rem_8rem_9rem_minmax(0,1fr)]" : "sm:grid-cols-[8rem_8rem_9rem_minmax(0,1fr)]")}>
        {choice.grid ? (
          <div className="min-w-0">
            <p className="ui-label"><UiText>How many</UiText></p>
            <p className="flex h-10 items-center tabular-nums text-fg">{num(qty)} pcs</p>
          </div>
        ) : v0.purchaseUnits.length ? (
          <div className="col-span-2 sm:col-span-1"><BuyUnitQty line={line} unit={unit} onChange={onChange} id={id} /></div>
        ) : (
          <Field htmlFor={`${id}-q`} label={`How many (${unit})`}>
            <Input id={`${id}-q`} inputMode="numeric" className="tabular-nums" value={line.qty[v0.variantId] ?? ""} onChange={(e) => onChange({ qty: { [v0.variantId]: e.target.value } })} data-testid="bought-qty" />
          </Field>
        )}
        <Field htmlFor={`${id}-p`} label={`Price / ${billUnit} (${storeCurrencySymbol()})`}>
          <Input id={`${id}-p`} inputMode="decimal" className="tabular-nums" value={line.price ?? (billQty && line.amount.trim() && Number.isFinite(Number(line.amount)) ? String(Math.round((Number(line.amount) / billQty) * 100) / 100) : "")} onChange={(e) => onPrice(e.target.value)} data-testid="bought-price" />
        </Field>
        <Field htmlFor={`${id}-a`} label={`Line total (${storeCurrencySymbol()})`} hint={line.discount?.trim() ? "After the discount" : undefined}>
          <Input id={`${id}-a`} inputMode="decimal" className="tabular-nums" value={line.amount} onChange={(e) => onChange({ amount: e.target.value, price: undefined })} data-testid="bought-amount" />
        </Field>
        <p className="col-span-2 text-sm text-fg-muted sm:col-span-1 sm:pb-2.5" aria-live="polite" data-testid="bought-per-unit">
          {each === null ? <span className="text-fg-subtle">Cost {per} shows here</span> : (
            <>
              <span className="font-medium tabular-nums text-fg">{formatPrice(each)}</span> {per}
              {withExtras !== null && <> · <span className="tabular-nums text-fg">{formatPrice(withExtras)}</span> with extras</>}
            </>
          )}
          {lastEach !== null && <span className="block text-xs text-fg-muted" data-testid="bought-last-price">Last time {formatPrice(lastEach)} {per}</span>}
        </p>
      </div>
      {more ? (
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-[8rem_10rem]" data-testid="bought-more">
          <Field htmlFor={`${id}-disc`} label={`Discount (${storeCurrencySymbol()})`}>
            <Input id={`${id}-disc`} inputMode="decimal" className="tabular-nums" value={line.discount ?? ""} onChange={(e) => onChange({ discount: e.target.value })} data-testid="bought-discount" />
          </Field>
          {!choice.grid && !ordering && (
            <Field htmlFor={`${id}-dmg`} label={`Arrived damaged (${unit})`}>
              <Input id={`${id}-dmg`} inputMode="numeric" className="tabular-nums" value={line.damaged ?? ""} onChange={(e) => onChange({ damaged: e.target.value })} data-testid="bought-damaged" />
            </Field>
          )}
        </div>
      ) : (
        <Button type="button" variant="ghost" size="sm" className="-ml-2 mt-2" onClick={() => setMore(true)} data-testid="bought-more-toggle">
          <Plus className="h-4 w-4" aria-hidden="true" /> {choice.grid || ordering ? "Discount" : "Discount or damaged"}
        </Button>
      )}
      {jump !== null && jump > PRICE_JUMP && (
        <p className="mt-2 text-sm text-warning-fg" role="status" data-testid="bought-price-check">
          {Math.round(jump * 100)}% more than last time. Check the amount is the total paid for all of them.
        </p>
      )}
      {error && <p className="ui-field-error mt-2" role="alert">{error}</p>}
    </div>
  );
}

/** Colours down, sizes across: how many of each arrived. */
function QtyGrid({ line, onChange }: { line: Line; onChange: (p: Partial<Line>) => void }) {
  const items = line.choice.variants;
  const sizes = [...new Set(items.map((i) => sizeOf(i) ?? ""))];
  const colors = [...new Set(items.map((i) => colorOf(i) ?? ""))];
  const at = new Map(items.map((i) => [`${colorOf(i) ?? ""}|${sizeOf(i) ?? ""}`, i]));
  return (
    <div className="mt-2 overflow-x-auto pb-1">
      <Table data-no-stack="" className="w-auto border-separate border-spacing-1 text-sm" data-testid="bought-grid">
        <caption className="sr-only"><UiText>How many of each colour and size</UiText></caption>
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 z-10 bg-surface"><span className="sr-only"><UiText>Colour</UiText></span></th>
            {sizes.map((s) => <th key={s} scope="col" className="px-1 text-center text-xs font-medium text-fg-muted">{s || "—"}</th>)}
          </tr>
        </thead>
        <tbody>
          {colors.map((c) => (
            <tr key={c}>
              {/* Pinned while the sizes scroll sideways on a phone, on a solid surface so inputs pass under it, never cut. */}
              <th scope="row" className="sticky left-0 z-10 whitespace-nowrap bg-surface pr-2 text-left text-xs font-medium text-fg">{c || "—"}</th>
              {sizes.map((s) => {
                const v = at.get(`${c}|${s}`);
                if (!v) return <td key={s} />;
                return (
                  <td key={s}>
                    <Input
                      aria-label={`${[c, s].filter(Boolean).join(" ")} — how many`}
                      inputMode="numeric"
                      className="h-10 w-14 px-1 text-center tabular-nums"
                      value={line.qty[v.variantId] ?? ""}
                      onChange={(e) => onChange({ qty: { ...line.qty, [v.variantId]: e.target.value } })}
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

