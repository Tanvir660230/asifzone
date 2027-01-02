"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Minus, Plus, ShoppingBag, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/api-client";
import { listSuppliers, purchasingKeys } from "@/lib/api/purchasing";
import { setItemSettings } from "@/lib/api/stock-smart";
import { getBuyPlan, getSupplierCards, planKeys, supplierMessage, type BuyPlanLine } from "@/lib/api/stock-plan";
import { formatPriceWhole } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { BoughtStart } from "./bought-sheet";
import { ItemThumb } from "./item-thumb";
import { num } from "./stock-shared";
import { UiText } from "@/components/ui/ui-text";

const COVER = [3, 5, 7, 14, 30];

/**
 * The buy list (stock page phase 4, owner 2026-12-02): what to buy now, grouped by supplier — learned from this shop's own
 * sales (recent days weigh more), each supplier's real delivery time, and what customers are waiting for. Say how many
 * days to cover, or how many pieces you will bring ("32"): the pieces go to the waiting orders first, then to what runs
 * out soonest. Every line says why it is there. Copy a supplier's list (Bangla or English) to send it; when the goods
 * come, Record purchase opens the purchase form with the lines filled in.
 */
export function BuyPlanSheet({ canEditSettings, onRecord, onClose }: { canEditSettings: boolean; onRecord: (start: BoughtStart) => void; onClose: () => void }) {
  const qc = useQueryClient();
  const [days, setDays] = useState(() => readDays());
  const [piecesText, setPiecesText] = useState("");
  const pieces = /^\d+$/.test(piecesText) && Number(piecesText) > 0 ? Number(piecesText) : null;
  const plan = useQuery({ queryKey: planKeys.buy(days, pieces), queryFn: () => getBuyPlan(days, pieces), placeholderData: (p) => p });
  const cards = useQuery({ queryKey: planKeys.suppliers, queryFn: getSupplierCards, staleTime: 300_000 });
  const [edits, setEdits] = useState<Map<string, number>>(new Map());
  useEffect(() => setEdits(new Map()), [days, pieces]);
  useEffect(() => {
    try {
      localStorage.setItem("stock.buy.days", String(days));
    } catch {
      /* private mode */
    }
  }, [days]);

  const lines = useMemo(() => plan.data?.lines ?? [], [plan.data]);
  const qtyOf = (l: BuyPlanLine) => edits.get(l.variantId) ?? l.qty;
  const groups = useMemo(() => {
    const m = new Map<string, { id: string | null; name: string; lines: BuyPlanLine[] }>();
    for (const l of lines) {
      const key = l.supplier?.id ?? "none";
      const g = m.get(key) ?? { id: l.supplier?.id ?? null, name: l.supplier?.name ?? "No usual supplier yet", lines: [] };
      g.lines.push(l);
      m.set(key, g);
    }
    return [...m.values()].sort((a, b) => (a.id === null ? 1 : b.id === null ? -1 : a.name.localeCompare(b.name)));
  }, [lines]);
  const total = lines.reduce((s, l) => s + qtyOf(l), 0);
  const value = lines.reduce((s, l) => s + (l.unitCost ?? 0) * qtyOf(l), 0);
  const notes = plan.data?.notes ?? (plan.data?.ads.note ? [plan.data.ads.note] : []);
  const owedLines = lines.filter((l) => l.owed > 0 && qtyOf(l) > 0);

  async function copy(g: { lines: BuyPlanLine[] }, lang: "bn" | "en") {
    try {
      await navigator.clipboard.writeText(supplierMessage(g.lines.map((l) => ({ ...l, qty: qtyOf(l) })), lang));
      toast.success(lang === "bn" ? "Message copied (Bangla)" : "Message copied");
    } catch {
      toast.error("Couldn't copy — try again");
    }
  }

  return (
    <Modal open onClose={onClose} title="Buy list" description="From your own sales, each supplier's real delivery time and the orders waiting." widthClassName="max-w-2xl">
      <div className="space-y-5" data-testid="buy-plan">
        {/* the two questions: for how many days, and (optionally) how many pieces */}
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <div>
            <p className="mb-1.5 text-sm font-medium text-fg"><UiText>Cover</UiText></p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Days to cover">
              {COVER.map((d) => (
                <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)} className={cn("h-9 rounded-full px-3.5 text-sm font-medium transition-colors", days === d ? "bg-fg text-surface" : "bg-accent/[0.05] text-fg hover:bg-accent/[0.08]")}>
                  {d} days
                </button>
              ))}
            </div>
          </div>
          <div>
            <label htmlFor="buy-pieces" className="mb-1.5 block text-sm font-medium text-fg"><UiText>Bringing (pieces)</UiText></label>
            <div className="flex items-center gap-1.5">
              <button type="button" aria-label="Fewer pieces" onClick={() => setPiecesText(String(Math.max(0, (pieces ?? total) - 1)))} className="grid h-10 w-10 place-items-center rounded-xl bg-accent/[0.05]"><Minus className="h-4 w-4" /></button>
              <input id="buy-pieces" inputMode="numeric" placeholder={String(total || "")} value={piecesText} onChange={(e) => setPiecesText(e.target.value.replace(/\D/g, ""))} className="ui-card h-10 w-20 text-center text-base font-semibold tabular-nums text-fg" />
              <button type="button" aria-label="More pieces" onClick={() => setPiecesText(String((pieces ?? total) + 1))} className="grid h-10 w-10 place-items-center rounded-xl bg-accent/[0.05]"><Plus className="h-4 w-4" /></button>
            </div>
          </div>
        </div>

        {/* how the demand was read: ads, orders that usually don't stick, one-off bulk orders left out */}
        {notes.length > 0 && (
          <ul className="space-y-1 rounded-xl bg-info-soft px-3 py-2 text-sm text-info-fg" data-testid="buy-plan-notes">
            {notes.map((n) => (
              <li key={n} className="flex items-start gap-2"><Sparkles className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{n}</li>
            ))}
          </ul>
        )}

        {plan.isLoading ? (
          <div className="space-y-2" aria-busy="true"><Skeleton className="h-16 w-full rounded-2xl" /><Skeleton className="h-40 w-full rounded-2xl" /></div>
        ) : plan.isError ? (
          <p className="text-sm text-fg-muted">{getErrorMessage(plan.error, "The buy list couldn't be worked out.")} <button type="button" className="underline" onClick={() => plan.refetch()}><UiText>Try again</UiText></button></p>
        ) : lines.length === 0 ? (
          <p className="rounded-2xl bg-success-soft px-4 py-6 text-center text-sm text-success-fg max-sm:py-5" data-testid="buy-plan-empty">Nothing to buy for {days} days — every item has enough.</p>
        ) : (
          <>
            <dl className="grid grid-cols-3 gap-2" aria-live="polite">
              <div className="rounded-2xl bg-accent/[0.04] px-3 py-2.5"><dt className="text-xs text-fg-muted"><UiText>Pieces</UiText></dt><dd className="text-xl font-semibold tabular-nums text-fg">{num(total)}</dd></div>
              <div className="rounded-2xl bg-accent/[0.04] px-3 py-2.5"><dt className="text-xs text-fg-muted"><UiText>At buy price</UiText></dt><dd className="text-xl font-semibold tabular-nums text-fg">{value > 0 ? formatPriceWhole(value) : "—"}</dd></div>
              <div className={cn("rounded-2xl px-3 py-2.5", owedLines.length ? "bg-danger-soft" : "bg-accent/[0.04]")}><dt className={cn("text-xs", owedLines.length ? "text-danger-fg" : "text-fg-muted")}><UiText>Orders waiting</UiText></dt><dd className={cn("text-xl font-semibold tabular-nums", owedLines.length ? "text-danger-fg" : "text-fg")}>{num(plan.data!.totals.ordersWaiting)}</dd></div>
            </dl>
            {pieces !== null && pieces < plan.data!.totals.owedPieces && (
              <p className="rounded-xl bg-warning-soft px-3 py-2 text-sm text-warning-fg">{num(plan.data!.totals.owedPieces)} pieces are owed to customers — those stay in, even past {num(pieces)}.</p>
            )}

            {groups.map((g) => {
              const card = g.id ? cards.data?.suppliers.find((c) => c.supplierId === g.id) : undefined;
              const lead = lines.find((l) => l.supplier?.id === g.id);
              const chosen = g.lines.filter((l) => qtyOf(l) > 0);
              return (
                <section key={g.id ?? "none"} aria-label={g.name} className="space-y-2" data-testid="buy-plan-group">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="ui-subheading">{g.name}</h3>
                      <p className="text-xs text-fg-muted">
                        {lead ? `Arrives in ~${num(lead.leadDays)} day${lead.leadDays === 1 ? "" : "s"}${lead.leadLearned ? " (from its deliveries)" : " (setting)"}` : ""}
                        {card?.onTimeShare != null ? ` · on time ${Math.round(card.onTimeShare * 100)}%` : ""}
                        {card?.shortLineShare != null && card.shortLineShare > 0 ? ` · short on ${Math.round(card.shortLineShare * 100)}% of lines` : ""}
                      </p>
                    </div>
                    {g.id === null && canEditSettings && <SetSupplier lines={g.lines} onDone={() => qc.invalidateQueries({ queryKey: ["stock-hub"] })} />}
                  </div>
                  <ul className="ui-inset divide-y divide-line-subtle overflow-hidden">
                    {g.lines.map((l) => (
                      <li key={l.variantId} className={cn("grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5", l.owed > 0 && "bg-danger-soft/40")} data-testid="buy-plan-line">
                        <ItemThumb imageUrl={l.imageUrl} name={l.productName} unit={l.unit} />
                        <div className="min-w-0">
                          {/* the size is what matters on a phone: its own bold line under the product */}
                          <p className="line-clamp-2 text-xs text-fg-muted">{l.productName}</p>
                          <p className="truncate text-sm font-semibold text-fg">{[l.size, l.color].filter((x) => x && !/^(-|standard|default)$/i.test(x) && !l.productName.toLowerCase().split(/[^\p{L}\p{N}]+/u).includes(x.toLowerCase())).join(" · ") || l.name}</p>
                          <p className={cn("line-clamp-2 text-xs", l.owed > 0 ? "text-danger-fg" : "text-fg-muted")}>{l.reason}</p>
                        </div>
                        <div className="flex items-center gap-1">
                          <button type="button" aria-label={`One less ${l.name}`} onClick={() => setEdits((m) => new Map(m).set(l.variantId, Math.max(0, qtyOf(l) - 1)))} className="grid h-9 w-9 place-items-center rounded-lg bg-accent/[0.05]"><Minus className="h-3.5 w-3.5" /></button>
                          <span className="w-8 text-center text-base font-semibold tabular-nums text-fg" aria-label={`${l.name}: ${qtyOf(l)}`}>{num(qtyOf(l))}</span>
                          <button type="button" aria-label={`One more ${l.name}`} onClick={() => setEdits((m) => new Map(m).set(l.variantId, qtyOf(l) + 1))} className="grid h-9 w-9 place-items-center rounded-lg bg-accent/[0.05]"><Plus className="h-3.5 w-3.5" /></button>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => copy(g, "bn")} disabled={!chosen.length} data-testid="buy-plan-copy-bn"><Copy className="h-4 w-4" aria-hidden="true" /> Copy for supplier (বাংলা)</Button>
                    <Button size="sm" variant="outline" onClick={() => copy(g, "en")} disabled={!chosen.length}>English</Button>
                    <Button size="sm" variant="outline" disabled={!chosen.length} onClick={() => onRecord({ supplierName: g.id ? g.name : null, lines: chosen.map((l) => ({ variantId: l.variantId, qty: qtyOf(l), lastUnitCost: l.unitCost })) })} data-testid="buy-plan-record">
                      <ShoppingBag className="h-4 w-4" aria-hidden="true" /> Record purchase
                    </Button>
                  </div>
                </section>
              );
            })}
            <p className="text-xs text-fg-muted"><UiText>Sales: the last 8 weeks, recent days counted more. ★ in the message marks what customers are waiting for.</UiText></p>
          </>
        )}
      </div>
    </Modal>
  );
}

function readDays(): number {
  try {
    const n = Number(localStorage.getItem("stock.buy.days"));
    return COVER.includes(n) ? n : 7;
  } catch {
    return 7;
  }
}

/** Items with no usual supplier: pick one and it is saved on each (their other settings kept). */
function SetSupplier({ lines, onDone }: { lines: BuyPlanLine[]; onDone: () => void }) {
  const suppliers = useQuery({ queryKey: purchasingKeys.suppliers({ pageSize: 100 }), queryFn: () => listSuppliers({ pageSize: 100 }) });
  const [busy, setBusy] = useState(false);
  const options = suppliers.data?.suppliers ?? [];
  if (!options.length) return null;
  return (
    <Select
      aria-label="Usual supplier for these items"
      className="h-9 w-auto min-w-40 text-sm"
      disabled={busy}
      defaultValue=""
      onChange={async (e) => {
        const id = e.target.value;
        if (!id) return;
        setBusy(true);
        try {
          for (const l of lines) await setItemSettings(l.variantId, { ...l.settings, preferredSupplierId: id });
          toast.success(`Supplier set on ${num(lines.length)} item${lines.length === 1 ? "" : "s"}`);
          onDone();
        } catch (err) {
          toast.error(getErrorMessage(err, "Couldn't set the supplier"));
        } finally {
          setBusy(false);
        }
      }}
    >
      <option value=""><UiText>Set usual supplier…</UiText></option>
      {options.map((s) => <option key={s.id} value={s.id}>{s.displayName}</option>)}
    </Select>
  );
}
