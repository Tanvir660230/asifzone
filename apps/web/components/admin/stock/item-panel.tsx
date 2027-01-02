"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronLeft, Copy, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/api-client";
import { listStockMovements } from "@/lib/api/inventory";
import { recordStockWaste, stockKeys } from "@/lib/api/stock";
import { idempotencyKeyFor, settleIdempotencyKey } from "@/lib/idempotency";
import { listSuppliers, purchasingKeys } from "@/lib/api/purchasing";
import { setItemSettings, type StockListItem } from "@/lib/api/stock-smart";
import { formatBookDate, formatPrice, formatPriceWhole } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ItemThumb } from "./item-thumb";
import { CountState, LotsSection, SizePlan } from "./item-extras";
import { BOUGHT_POLICY_WORDS } from "./policy-sheet";
import { num, spacedUnit, variantWords } from "./stock-shared";
import { UiText } from "@/components/ui/ui-text";

/**
 * One item from the stock list (docs/STOCK_HUB.md §7): its figures, stock value, available-vs-reserved split, recent
 * movements and what to do with it. Reorder rules live in a collapsible section so the panel stays scannable.
 */
export interface ItemActions {
  onTrace: () => void;
  onPolicy?: () => void;
  /** The one thing to do with it now: fill what's owed, reorder what runs out, count it. */
  onFill?: () => void;
  onReorder?: () => void;
  onCount?: () => void;
}

const MOVEMENT_LABEL: Record<string, string> = {
  ORDER: "Order",
  CANCELLATION: "Cancelled",
  RETURN: "Return",
  RESTOCK: "Restock",
  ADJUSTMENT: "Adjustment",
  IMPORT: "Import",
  DAMAGED: "Damaged",
  LOST: "Lost",
};

const subtitleOf = (item: StockListItem) => (item.group === "FILL_TO_ORDER" ? `${spacedUnit(variantWords(item))} · filled when orders come` : item.group === "MATERIAL" ? "Material" : variantWords(item));

/** On a phone / tablet: the item in a sheet. (From 1280px the page shows ItemRail in its side column instead.) */
export function ItemPanel({ item, showCost, canAdjust, actions, onClose }: { item: StockListItem; showCost: boolean; canAdjust: boolean; actions: ItemActions; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title={item.productName} description={subtitleOf(item)} widthClassName="max-w-lg">
      <ItemDetail key={item.variantId} item={item} showCost={showCost} canAdjust={canAdjust} actions={actions} />
    </Modal>
  );
}

/** The item beside the list on laptop/desktop screens: its picture and name, then the same detail. */
export function ItemRail({ item, showCost, canAdjust, actions, onClose }: { item: StockListItem; showCost: boolean; canAdjust: boolean; actions: ItemActions; onClose: () => void }) {
  return (
    <section aria-label={item.label} className="space-y-5" data-testid="stock-item-rail">
      <button type="button" onClick={onClose} className="inline-flex items-center gap-1 text-sm text-fg-muted transition-colors duration-fast hover:text-fg" data-testid="stock-item-back">
        <ChevronLeft className="h-4 w-4" aria-hidden="true" /> <UiText>Activity</UiText>
      </button>
      <div className="flex items-center gap-4">
        <ItemThumb imageUrl={item.imageUrl} name={item.productName} unit={item.unit} attar={item.group === "FILL_TO_ORDER"} size="lg" />
        <div className="min-w-0">
          <h2 className="ui-heading">{item.productName}</h2>
          <p className="text-sm text-fg-muted">{subtitleOf(item)}</p>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(item.sku).then(() => toast.success(`Copied ${item.sku}`)).catch(() => {});
            }}
            className="mt-0.5 inline-flex items-center gap-1 text-xs tabular-nums text-fg-subtle transition-colors duration-fast hover:text-fg"
            title="Copy SKU"
          >
            <span>{item.sku}</span>
            <Copy className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      </div>
      <ItemDetail key={item.variantId} item={item} showCost={showCost} canAdjust={canAdjust} actions={actions} />
    </section>
  );
}

function ItemDetail({ item, showCost, canAdjust, actions }: { item: StockListItem; showCost: boolean; canAdjust: boolean; actions: ItemActions }) {
  const unit = item.unit === "pcs" ? "" : ` ${spacedUnit(item.unit)}`;
  const attar = item.group === "FILL_TO_ORDER";
  const { onTrace, onPolicy } = actions;
  const [wasting, setWasting] = useState(false);
  const canWaste = canAdjust && item.group === "MATERIAL" && item.stock > 0;
  const next = item.status === "NEEDS_FILL" && actions.onFill
    ? <Button onClick={actions.onFill} data-testid="stock-item-fill">Mark {num(item.policy?.owed ?? 0)} filled</Button>
    : (item.status === "OUT" || item.status === "LOW") && !attar && actions.onReorder
      ? <Button onClick={actions.onReorder} data-testid="stock-item-reorder-now">Reorder{item.reorder?.suggested ? ` ${num(item.reorder.suggested)}${unit || " pcs"}` : ""}</Button>
      : null;

  // the four figures (phase 1): on the shelf = free + for orders; owed = sold past the shelf — never negative
  const freeQty = item.figures.freeToSell;
  const shelfTotal = item.figures.onShelf;
  const freePct = shelfTotal > 0 ? Math.round((freeQty / shelfTotal) * 100) : 0;
  const paceLabel = item.usedPerDay && item.usedPerDay > 0
    ? `${num(item.usedPerDay >= 10 ? Math.round(item.usedPerDay) : Math.round(item.usedPerDay * 10) / 10)}/day`
    : "No 30d use";

  return (
    <div className="space-y-5" data-testid="stock-item-panel">
      {(next || actions.onCount || canWaste) && (
        <div className="flex flex-wrap gap-2">
          {next}
          {actions.onCount && <Button variant="outline" onClick={actions.onCount} data-testid="stock-item-count">Count it</Button>}
          {canWaste && <Button variant="ghost" onClick={() => setWasting(true)} data-testid="stock-item-waste">Wasted</Button>}
        </div>
      )}
      {wasting && <WasteDialog item={item} unit={unit.trim() || "pcs"} onClose={() => setWasting(false)} />}

      <dl className="ui-inset grid grid-cols-2 gap-px overflow-hidden bg-line-subtle" data-testid="stock-item-figures">
        <Figure label={attar ? "Filled" : "On the shelf"} value={`${num(item.figures.onShelf)}${unit}`} />
        <Figure label="For orders" value={num(item.figures.forOrders)} sub="not yet with the courier" />
        <Figure label="Free to sell" value={`${num(freeQty)}${unit}`} />
        <Figure label={attar ? "To fill" : "Owed to customers"} value={num(item.figures.owed)} tone={item.figures.owed > 0 ? "danger" : undefined} />
        <Figure
          label={attar ? "Can sell" : "Lasts"}
          value={attar ? (item.canSell === null ? "No limit" : num(item.canSell)) : item.daysLeft === null ? "—" : `${num(item.daysLeft)} days`}
          sub={!attar ? paceLabel : undefined}
        />
        <Figure
          label={showCost && item.worth != null ? "Worth at cost" : "Average cost"}
          value={showCost ? (item.worth != null ? formatPriceWhole(item.worth) : item.avgCost !== null ? formatPrice(item.avgCost) : "—") : "—"}
          sub={showCost && item.worth != null ? (item.avgCost !== null ? `Avg ${formatPrice(item.avgCost)}` : item.costPrice ? `${formatPrice(item.costPrice)} each, cost price` : undefined) : undefined}
        />
      </dl>

      <CountState item={item} />
      {showCost && (item.unvaluedQty ?? 0) > 0 && (
        <p className="rounded-xl bg-warning-soft px-3 py-2 text-sm text-warning-fg" data-testid="stock-item-unvalued">
          {num(item.unvaluedQty!)} of these have no cost yet, so the stock value leaves them out. Receive them against a bill, or set their cost, to value them.
        </p>
      )}

      {!attar && shelfTotal > 0 && item.reserved > 0 && (
        <div className="space-y-1.5" data-testid="stock-item-shelf-split">
          <div className="ui-stock-split-bar" role="img" aria-label={`${freePct}% free, ${100 - freePct}% reserved on orders`}>
            <span className="h-full bg-success-600" style={{ width: `${freePct}%` }} />
            <span className="h-full bg-warning-solid" style={{ width: `${100 - freePct}%` }} />
          </div>
          <p className="flex justify-between text-xs tabular-nums text-fg-muted">
            <span>Free: {num(freeQty)}{unit}</span>
            <span>On orders: {num(item.reserved)}{unit}</span>
          </p>
        </div>
      )}

      {attar ? (
        <div className="space-y-4">
          {(item.policy?.owed ?? 0) > 0 && <p className="text-sm text-fg">{num(item.policy!.owed)} bottle{item.policy!.owed === 1 ? "" : "s"} sold and waiting to be filled.</p>}
          {item.limitedBy && <p className="text-sm text-fg-muted">{item.limitedBy.name} runs out first — buy more of it to sell more.</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={onTrace} data-testid="stock-item-trace">Full history</Button>
            {onPolicy && <Button variant="ghost" onClick={onPolicy} data-testid="stock-item-policy">Selling rule</Button>}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Bought to order: sold at zero, covered when the goods are received. */}
          {item.group === "FINISHED" && (item.policy?.owed ?? 0) > 0 && (
            <p className="text-sm text-fg">{num(item.policy!.owed)} sold and owed — receiving the goods covers {item.policy!.owed === 1 ? "it" : "them"}.</p>
          )}
          <ReorderSettings key={item.variantId} item={item} canAdjust={canAdjust} unit={unit} />
          {item.group === "FINISHED" && onPolicy && (
            <Button variant="ghost" onClick={onPolicy} data-testid="stock-item-policy">
              Selling rule · {BOUGHT_POLICY_WORDS[item.policy?.policy ?? "TRACKED"].label}
            </Button>
          )}
        </div>
      )}

      <LotsSection item={item} canAdjust={canAdjust} />
      {item.group === "FINISHED" && <SizePlan item={item} />}

      <RecentMovements variantId={item.variantId} />
    </div>
  );
}

/** Inline last 5 ledger movements so staff can verify why stock is at its current count without leaving the hub. */
function RecentMovements({ variantId }: { variantId: string }) {
  const q = useQuery({
    queryKey: ["stock-item-movements", variantId],
    queryFn: () => listStockMovements({ variantId, pageSize: 5 }),
    staleTime: 30_000,
  });
  const rows = q.data?.items ?? [];

  return (
    <div className="space-y-2 border-t border-line-subtle pt-4" data-testid="stock-item-recent">
      <div className="flex items-center justify-between gap-2">
        <h3 className="ui-group-label"><UiText>Recent movements</UiText></h3>
        <Link href={`/admin/inventory?variantId=${variantId}`} className="text-xs font-medium text-fg underline underline-offset-4" data-testid="stock-item-movements">
          <UiText>Every stock movement</UiText>
        </Link>
      </div>
      {q.isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-4/5" />
        </div>
      ) : rows.length === 0 ? (
        <p className="text-xs text-fg-subtle"><UiText>No recorded movements yet.</UiText></p>
      ) : (
        <ul className="ui-card divide-y divide-line-subtle text-xs">
          {rows.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <span className="font-medium text-fg">{MOVEMENT_LABEL[m.reason] ?? m.reason}</span>
                <span className="ml-1.5 text-fg-subtle">{formatBookDate(m.createdAt.slice(0, 10))}</span>
                {m.note && <p className="truncate text-fg-muted">{m.note}</p>}
              </div>
              <span className={cn("shrink-0 font-semibold tabular-nums", m.change > 0 ? "text-success-fg" : m.change < 0 ? "text-danger-fg" : "text-fg-muted")}>
                {m.change > 0 ? `+${num(m.change)}` : num(m.change)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Material broken or spoiled outside a fill (docs/MATERIALS_PURCHASING.md §5): out of stock as damaged, with what happened. */
function WasteDialog({ item, unit, onClose }: { item: StockListItem; unit: string; onClose: () => void }) {
  const qc = useQueryClient();
  const formId = useState(() => `stock-waste:${item.variantId}:${Date.now().toString(36)}`)[0];
  const [qty, setQty] = useState("");
  const [note, setNote] = useState("");
  const n = /^\d+$/.test(qty.trim()) ? Number(qty) : 0;
  const valid = n >= 1 && n <= item.stock && note.trim().length >= 3;
  const save = useMutation({
    mutationFn: () => {
      const body = { variantId: item.variantId, quantity: n, note: note.trim() };
      return recordStockWaste(body, idempotencyKeyFor(formId, body));
    },
    onSuccess: (r) => {
      settleIdempotencyKey(formId);
      toast.success(r.replayed ? "Already recorded" : `${num(n)} ${unit} recorded as wasted`);
      void qc.invalidateQueries({ queryKey: stockKeys.all });
      void qc.invalidateQueries({ queryKey: ["stock-item-movements", item.variantId] });
      onClose();
    },
    onError: (e) => toast.error(getErrorMessage(e, "That couldn't be recorded")),
  });
  return (
    <Modal open onClose={onClose} title={`Wasted ${item.productName}`} description="Broken, spoiled or torn — it leaves stock as a loss." widthClassName="max-w-md"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!valid} onClick={() => save.mutate()} data-testid="waste-save">Record</Button></>}>
      <div className="space-y-4">
        <Field htmlFor="waste-qty" label={`How many (${unit})`} error={n > item.stock ? `Only ${num(item.stock)} in stock` : undefined}>
          <Input id="waste-qty" inputMode="numeric" className="tabular-nums sm:max-w-40" value={qty} onChange={(e) => setQty(e.target.value)} data-testid="waste-qty" />
        </Field>
        <Field htmlFor="waste-note" label="What happened" required>
          <Input id="waste-note" value={note} maxLength={300} placeholder="e.g. cracked while packing" onChange={(e) => setNote(e.target.value)} data-testid="waste-note" />
        </Field>
      </div>
    </Modal>
  );
}

function Figure({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: string; tone?: "danger" }) {
  return (
    <div className={cn("px-3 py-2.5", tone === "danger" ? "bg-danger-soft" : "bg-surface")}>
      <dt className="text-xs text-fg-muted"><UiText>{label}</UiText></dt>
      <dd className={cn("mt-0.5 text-base font-semibold tabular-nums", tone === "danger" ? "text-danger-fg" : "text-fg")}>{value}</dd>
      {sub && <dd className="mt-0.5 text-xs tabular-nums text-fg-subtle">{sub}</dd>}
    </div>
  );
}

function ReorderSettings({ item, canAdjust, unit }: { item: StockListItem; canAdjust: boolean; unit: string }) {
  const qc = useQueryClient();
  const [expanded, setExpanded] = useState(false);
  const [supplier, setSupplier] = useState(item.settings.preferredSupplierId ?? "");
  const [lead, setLead] = useState(String(item.settings.leadTimeDays));
  const [cover, setCover] = useState(String(item.settings.coverDays));
  const [point, setPoint] = useState(item.settings.reorderPoint == null ? "" : String(item.settings.reorderPoint));
  const [safety, setSafety] = useState(item.settings.safetyStock == null ? "" : String(item.settings.safetyStock));
  const pointN = point.trim() === "" ? null : Number(point);
  const safetyN = safety.trim() === "" ? null : Number(safety);
  const suppliers = useQuery({ queryKey: purchasingKeys.suppliers({ status: "ACTIVE", pageSize: 200 }), queryFn: () => listSuppliers({ status: "ACTIVE", pageSize: 200 }), enabled: canAdjust });
  const leadN = Number(lead);
  const coverN = Number(cover);
  const leadBad = !Number.isInteger(leadN) || leadN < 0 || leadN > 120;
  const coverBad = !Number.isInteger(coverN) || coverN < 7 || coverN > 180;
  const changed = supplier !== (item.settings.preferredSupplierId ?? "") || leadN !== item.settings.leadTimeDays || coverN !== item.settings.coverDays
    || pointN !== (item.settings.reorderPoint ?? null) || safetyN !== (item.settings.safetyStock ?? null);
  const save = useMutation({
    mutationFn: () => setItemSettings(item.variantId, { preferredSupplierId: supplier || null, leadTimeDays: leadN, coverDays: coverN, reorderPoint: pointN, safetyStock: safetyN }),
    onSuccess: () => {
      toast.success("Reorder settings saved");
      void qc.invalidateQueries({ queryKey: stockKeys.all });
    },
    onError: (e) => toast.error(getErrorMessage(e, "The settings couldn't be saved")),
  });

  const supplierName = (suppliers.data?.suppliers ?? []).find((s) => s.id === supplier)?.displayName;
  const ruleSummary = [
    supplierName ?? null,
    `${item.settings.leadTimeDays}d lead`,
    `${item.settings.coverDays}d cover`,
    item.settings.reorderPoint != null ? `Min ${num(item.settings.reorderPoint)}` : null,
  ].filter(Boolean).join(" · ");

  return (
    <div className="space-y-3">
      <p className="text-sm text-fg" data-testid="stock-item-reorder">
        {item.reorder === null
          ? "Not used in the last 30 days, so there's nothing to reorder yet."
          : item.reorder.suggested === 0
            ? `Enough for now. Reorder by ${formatBookDate(item.reorder.orderBy)}.`
            : `Reorder ${num(item.reorder.suggested)}${unit || " pcs"} by ${formatBookDate(item.reorder.orderBy)}.`}
      </p>
      {canAdjust && (
        <div className="ui-stock-accordion">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="ui-stock-accordion-trigger"
            data-testid="item-rules-toggle"
          >
            <span className="flex min-w-0 items-center gap-2">
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-fg"><UiText>Reorder rules</UiText></span>
                <span className="block truncate text-xs tabular-nums text-fg-muted">{ruleSummary}</span>
              </span>
            </span>
            <ChevronDown className={cn("h-4 w-4 shrink-0 text-fg-muted transition-transform duration-fast", expanded && "rotate-180")} aria-hidden="true" />
          </button>

          {expanded && (
            <form
              className="space-y-3 border-t border-line-subtle bg-surface p-3.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (!leadBad && !coverBad && changed) save.mutate();
              }}
            >
              <Field htmlFor="item-supplier" label="Usually bought from">
                <Select id="item-supplier" value={supplier} onChange={(e) => setSupplier(e.target.value)} disabled={suppliers.isLoading}>
                  <option value="">{suppliers.isLoading ? "Loading…" : "Not set — use the last supplier"}</option>
                  {(suppliers.data?.suppliers ?? []).map((s) => <option key={s.id} value={s.id}>{s.displayName}</option>)}
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field htmlFor="item-lead" label="Days to arrive" error={leadBad ? "0 to 120 days" : undefined}>
                  <Input id="item-lead" inputMode="numeric" value={lead} onChange={(e) => setLead(e.target.value.replace(/\D/g, ""))} data-testid="item-lead" />
                </Field>
                <Field htmlFor="item-cover" label="Days of stock to keep" error={coverBad ? "7 to 180 days" : undefined}>
                  <Input id="item-cover" inputMode="numeric" value={cover} onChange={(e) => setCover(e.target.value.replace(/\D/g, ""))} data-testid="item-cover" />
                </Field>
                <Field htmlFor="item-point" label={`Reorder at (${unit.trim() || "pcs"})`} hint="Optional. At or below this it shows as low.">
                  <Input id="item-point" inputMode="numeric" value={point} placeholder="Not set" onChange={(e) => setPoint(e.target.value.replace(/\D/g, ""))} data-testid="item-reorder-point" />
                </Field>
                <Field htmlFor="item-safety" label={`Always keep (${unit.trim() || "pcs"})`} hint="Optional. Added on top of every reorder.">
                  <Input id="item-safety" inputMode="numeric" value={safety} placeholder="0" onChange={(e) => setSafety(e.target.value.replace(/\D/g, ""))} data-testid="item-safety-stock" />
                </Field>
              </div>
              <Button type="submit" variant="outline" disabled={!changed || leadBad || coverBad} loading={save.isPending} data-testid="item-settings-save">Save settings</Button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
