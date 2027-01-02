"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Boxes, CircleHelp, CloudOff, Layers3, Loader2, Minus, Plus, RotateCcw, ScanLine, Search } from "lucide-react";
import { COUNT_SESSION_KIND_LABELS, type CountSessionLineView } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { SegmentedControl } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { CameraScanner, type CameraFeedback } from "@/components/admin/parcel-scans/camera-scanner";
import { ApiError, getErrorMessage } from "@/lib/api-client";
import { getStockOverview } from "@/lib/api/stock";
import * as countApi from "@/lib/api/stock-count";
import { formatStoreDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CountProductCard, variantWords } from "./count-product-card";
import { LineSheet, TypeSheet } from "./count-line-sheet";
import { CountReview } from "./count-review";
import { CountFocus } from "./count-focus";
import { CountProductFocus, type FocusMode } from "./count-product-focus";
import { beep } from "./beep";
import { useCountOps } from "./use-count-ops";
import { CountAddSheet, type AddedToCount } from "./count-add-sheet";
import { CountWordsProvider } from "./count-words";
import { GoodsInReview } from "../goods-in/goods-in-review";
import { GoodsInDone } from "../goods-in/goods-in-done";
import { UiText } from "@/components/ui/ui-text";

type Tab = "todo" | "done" | "diff";

/**
 * The counting screen (made for a phone at the shelf): products with a row per size, big − / + and a tap to type, a
 * scanner that adds one per sticker, Undo, and a sync line that says when taps are waiting for the network. Staff count
 * blind; the owner or a manager also sees the books' figure, the differences, and finishes the count from Review.
 *
 * A goods in (kind RECEIPT — a supplier's delivery counted in) uses the same screen: the figure beside each size is how
 * many were asked for, and Check & finish opens the goods-in check (prices, the bill) instead of the count's review.
 */
export function CountScreen({ id }: { id: string }) {
  const router = useRouter();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: countApi.countKeys.one(id), queryFn: () => countApi.getCountSession(id), refetchInterval: 20_000 });
  const s = q.data;
  const receipt = s?.kind === "RECEIPT";
  const home = receipt ? "/admin/stock/goods-in" : "/admin/stock/count";
  const closed = Boolean(s && (s.status !== "DRAFT" || s.finalizing));
  const onClosed = useCallback((lostTaps: number) => {
    if (lostTaps) toast.warning(`This count was finished on another phone — your last ${lostTaps} tap${lostTaps === 1 ? " wasn't" : "s weren't"} saved.`);
    else toast.info("This count was finished or cancelled on another phone.");
    void qc.invalidateQueries({ queryKey: countApi.countKeys.one(id) });
  }, [id, qc]);
  const ops = useCountOps(id, s?.linesView, { closed, onClosed });
  const [tab, setTab] = useState<Tab>("todo");
  const [query, setQuery] = useState("");
  const [typing, setTyping] = useState<CountSessionLineView | null>(null);
  const [more, setMore] = useState<CountSessionLineView | null>(null);
  const [scanning, setScanning] = useState(false);
  const [feedback, setFeedback] = useState<CameraFeedback | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [unknownOpen, setUnknownOpen] = useState(false);
  const [needsReason, setNeedsReason] = useState<Set<string>>(new Set());
  const [focus, setFocus] = useState<{ mode: FocusMode; at: number } | null>(null);
  const [unknownPrefill, setUnknownPrefill] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [lastScanned, setLastScanned] = useState<CountSessionLineView | null>(null);
  // "Add to this count": the whole shop searched (count-add-sheet.tsx), opened with what was typed in the find box.
  const [adding, setAdding] = useState<string | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: countApi.countKeys.one(id) });
  const lineSave = useMutation({
    mutationFn: (v: { variantId: string; input: Parameters<typeof countApi.updateCountLine>[2] }) => countApi.updateCountLine(id, v.variantId, v.input),
    onSuccess: (_r, v) => {
      setNeedsReason((n) => {
        const next = new Set(n);
        if (v.input.reason) next.delete(v.variantId);
        return next;
      });
      void refresh();
    },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't save")),
  });

  const lines = useMemo(() => s?.linesView ?? [], [s?.linesView]);
  const figureOf = (l: CountSessionLineView) => ops.figures.get(l.variantId) ?? { good: l.good, damaged: l.damaged, counted: l.counted };
  const countedCount = lines.filter((l) => figureOf(l).counted).length;

  const visible = useMemo(() => {
    const words = query.trim().toLowerCase();
    return lines.filter((l) => {
      const f = ops.figures.get(l.variantId) ?? { good: l.good, damaged: l.damaged, counted: l.counted };
      if (words && !words.split(/\s+/).every((w) => `${l.productName} ${l.sku} ${l.size ?? ""} ${l.color ?? ""}`.toLowerCase().includes(w))) return false;
      if (category && l.categoryName !== category) return false;
      if (closed || words) return true;
      if (tab === "todo") return !f.counted;
      if (tab === "done") return f.counted;
      // a goods in: short or extra against the list, and anything that came without being asked for
      if (receipt) return f.counted && (l.expected === null ? f.good > 0 : f.good !== l.expected);
      return f.counted && l.expected !== null && f.good !== l.expected;
    });
  }, [lines, ops.figures, query, tab, closed, category, receipt]);
  const categories = useMemo(() => [...new Set(lines.map((l) => l.categoryName).filter((c): c is string => Boolean(c)))].sort(), [lines]);
  // One by one goes through the items of the chosen category (or all), starting at the first not counted yet.
  const focusLines = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return lines.filter((l) => {
      if (category && l.categoryName !== category) return false;
      // Every word must match somewhere (name, SKU, size, colour): "black full" finds the black full-sleeve sizes.
      const text = `${l.productName} ${l.sku} ${l.size ?? ""} ${l.color ?? ""}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [lines, category, query]);
  const focusProducts = useMemo(() => {
    const byProduct = new Map<string, CountSessionLineView[]>();
    for (const l of focusLines) byProduct.set(l.productId, [...(byProduct.get(l.productId) ?? []), l]);
    return [...byProduct.entries()].map(([productId, ls]) => ({ productId, lines: ls }));
  }, [focusLines]);
  const isCounted = (l: CountSessionLineView) => (ops.figures.get(l.variantId) ?? l).counted;
  // Each mode opens at the first thing not counted yet.
  const openFocus = (mode: FocusMode) => {
    const at = mode === "size" ? focusLines.findIndex((l) => !isCounted(l)) : focusProducts.findIndex((p) => p.lines.some((l) => !isCounted(l)));
    setFocus({ mode, at: at === -1 ? 0 : at });
  };
  const addOtherSizes = async (productId: string) => {
    try {
      await countApi.addCountLines(id, { productIds: [productId] });
      await refresh();
      toast.success("All sizes are on the count now");
    } catch (err) {
      toast.error(getErrorMessage(err, "Couldn't add the sizes"));
    }
  };
  // After adding: show what was added (its name in the find box, on the To count tab) and flash its first size.
  const onAdded = async ({ focus, variantIds }: AddedToCount) => {
    setAdding(null);
    setCategory(null);
    setTab("todo");
    setQuery(focus);
    await refresh();
    if (variantIds[0]) flash(variantIds[0]);
  };
  const restToZero = (ls: CountSessionLineView[]) => ls.filter((l) => !isCounted(l)).forEach((l) => ops.push(l.variantId, "good", { setTo: 0 }));
  const groups = useMemo(() => {
    const byProduct = new Map<string, CountSessionLineView[]>();
    for (const l of visible) byProduct.set(l.productId, [...(byProduct.get(l.productId) ?? []), l]);
    return [...byProduct.entries()];
  }, [visible]);

  const flash = (variantId: string) => {
    setHighlight(variantId);
    setTimeout(() => setHighlight((h) => (h === variantId ? null : h)), 900);
  };

  // A scanned sticker: its SKU (or the variant id in a QR) adds one; an item not on this count is added first.
  async function onCode(raw: string) {
    const code = raw.trim().toLowerCase();
    const hit = lines.find((l) => l.sku.toLowerCase() === code || l.variantId.toLowerCase() === code || code.endsWith(`/${l.sku.toLowerCase()}`));
    if (hit) {
      ops.push(hit.variantId, "good", { delta: hit.step });
      flash(hit.variantId);
      beep(true);
      setLastScanned(hit);
      setFeedback({ tone: "ok", text: `+${hit.step} ${hit.productName} · ${variantWords(hit)} → ${figureOf(hit).good + hit.step}` });
      return;
    }
    setFeedback({ tone: "busy", text: "Looking it up…" });
    try {
      const overview = await getStockOverview();
      const item = overview.groups.flatMap((g) => g.items).find((i) => i.sku.toLowerCase() === code || i.variantId.toLowerCase() === code);
      if (!item) {
        beep(false);
        setFeedback({ tone: "error", text: `No item with code ${raw}` });
        return;
      }
      await countApi.addCountLines(id, { variantIds: [item.variantId] });
      ops.push(item.variantId, "good", { delta: 1 });
      await refresh();
      setFeedback({ tone: "ok", text: `Added ${item.name} to this count · 1` });
    } catch (err) {
      setFeedback({ tone: "error", text: getErrorMessage(err, "Couldn't add it") });
    }
  }

  if (q.isError) return <ErrorState onRetry={() => void q.refetch()} />;
  if (!s) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-10 w-2/3 rounded-xl" />
        <Skeleton className="h-40 w-full rounded-2xl" />
        <Skeleton className="h-40 w-full rounded-2xl" />
      </div>
    );
  }

  const progress = lines.length ? countedCount / lines.length : 0;
  const tabs = [
    { value: "todo" as const, label: `To count ${lines.length - countedCount}` },
    { value: "done" as const, label: `Counted ${countedCount}` },
    ...(s.seesExpected ? [{ value: "diff" as const, label: receipt ? "Short / extra" : "Differences" }] : []),
  ];

  return (
    <CountWordsProvider value={receipt ? { receipt: true, expected: "Asked" } : { receipt: false, expected: "Books" }}>
    <div className="max-w-2xl pb-24 lg:pb-0">
      {/* Sticky header: where you are, how far, and search — the counting list scrolls under it. */}
      <div className="sticky top-0 z-sticky -mx-4 bg-canvas/95 px-4 pb-3 pt-2 backdrop-blur-sm sm:-mx-6 sm:px-6">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-semibold tracking-tight text-fg">{s.name}</h1>
            <p className="truncate text-xs text-fg-muted">
              {COUNT_SESSION_KIND_LABELS[s.kind]}
              {receipt && s.goodsIn?.reference ? ` · memo ${s.goodsIn.reference}` : ""}
              {s.status === "DRAFT" ? (s.blind && !s.seesExpected ? " · blind count" : "") : s.status === "FINAL" ? ` · ${receipt ? "done" : "final"}${s.finalizedAt ? ` ${formatStoreDateTime(s.finalizedAt)}` : ""}` : " · cancelled"}
            </p>
          </div>
          <SyncPill pending={ops.pending} online={ops.online} />
        </div>
        <div className="mt-3 flex items-center gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-accent/[0.07]" role="progressbar" aria-valuemin={0} aria-valuemax={lines.length} aria-valuenow={countedCount} aria-label="Counted">
            <div className="h-full rounded-full bg-accent transition-[width] duration-slow ease-smooth" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
          <span className="shrink-0 text-xs font-medium tabular-nums text-fg-muted">
            {countedCount} / {lines.length}
          </span>
        </div>
        {!closed && (
          <div className="mt-3 space-y-2.5">
            <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
                <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find an item or SKU" className="pl-9" aria-label="Find an item" />
              </div>
              <Button variant="outline" size="icon" onClick={() => { setFeedback(null); setScanning(true); }} aria-label="Scan stickers" title="Scan stickers">
                <ScanLine size={18} />
              </Button>
            </div>
            {!query && <SegmentedControl options={tabs} value={tab} onChange={setTab} aria-label="Show" className="w-full" />}
            {categories.length > 1 && (
              <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] sm:-mx-6 sm:px-6" role="group" aria-label="Category">
                {[null, ...categories].map((c) => (
                  <button
                    key={c ?? "all"}
                    type="button"
                    aria-pressed={category === c}
                    onClick={() => setCategory(c)}
                    className={cn(
                      "h-8 shrink-0 rounded-full px-3.5 text-sm font-medium transition-colors",
                      category === c ? "bg-fg text-surface" : "bg-accent/[0.05] text-fg-muted hover:text-fg",
                    )}
                  >
                    {c ?? "All"}
                  </button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => openFocus("size")} disabled={focusLines.length === 0}>
                <Layers3 size={17} aria-hidden="true" /> By size
              </Button>
              <Button variant="outline" onClick={() => openFocus("product")} disabled={focusLines.length === 0}>
                <Boxes size={17} aria-hidden="true" /> By product
              </Button>
            </div>
          </div>
        )}
      </div>

      {ops.error && <p className="mb-3 rounded-xl bg-warning-soft px-3 py-2 text-sm text-warning-fg">{ops.error}</p>}
      {(s.finalizing || ops.waitingForFinal) && s.status === "DRAFT" && (
        <p role="status" className="mb-3 rounded-xl bg-info-soft px-3 py-2 text-sm text-info-fg">
          <UiText>This count is being made final right now. Taps are kept on this phone until it&apos;s done.</UiText>
        </p>
      )}

      {receipt && s.status === "FINAL" && s.goodsIn?.outcome && <GoodsInDone outcome={s.goodsIn.outcome} reference={s.goodsIn.reference} />}
      {!receipt && s.status === "FINAL" && s.result && <FinalSummary result={s.result} onCorrect={s.canFinalize ? async () => {
        try {
          const c = await countApi.correctCountSession(id);
          router.push(`/admin/stock/count/${c.id}`);
        } catch (err) {
          toast.error(getErrorMessage(err, "Couldn't start a correction"));
        }
      } : undefined} />}

      {/* A cycle count holds only what is due — say so, so a missing item reads as "add it", not "it's lost". */}
      {s.kind === "CYCLE" && !closed && !query && (
        <p className="mb-1 mt-2 text-xs text-fg-muted">
          Only what&apos;s due today is on a cycle count.{" "}
          <button type="button" onClick={() => setAdding("")} className="font-medium text-accent underline-offset-2 hover:underline">
            <UiText>Count something else</UiText>
          </button>
        </p>
      )}

      <div className="mt-2 space-y-3">
        {groups.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line-strong px-4 py-10 text-center text-sm text-fg-muted">
            <p>
              {query
                ? `“${query.trim()}” isn't on this ${receipt ? "list" : "count"}.`
                : receipt && lines.length === 0
                  ? "Scan a sticker, or add the products that came."
                  : tab === "todo"
                    ? receipt ? "Everything is counted. Check it and press Done." : "Everything is counted. Review it, or check the Counted tab."
                    : tab === "diff"
                      ? receipt ? "Everything came as asked so far." : "No differences so far."
                      : "Nothing counted yet."}
            </p>
            {query && !closed && (
              <Button variant="outline" size="sm" className="mt-3" onClick={() => setAdding(query.trim())}>
                <Search size={14} aria-hidden="true" /> Find it in the shop and add it
              </Button>
            )}
          </div>
        ) : (
          groups.map(([productId, ls]) => (
            <CountProductCard
              key={productId}
              productName={ls[0]!.productName}
              lines={ls}
              figures={ops.figures}
              seesExpected={s.seesExpected}
              readOnly={closed}
              highlight={highlight}
              needsReason={needsReason}
              onChange={(variantId, field, change) => {
                ops.push(variantId, field, change);
                flash(variantId);
              }}
              onType={setTyping}
              onMore={setMore}
              otherSizes={s.otherSizes[productId] ?? 0}
              onRestToZero={() => restToZero(lines.filter((l) => l.productId === productId))}
              onAddOtherSizes={() => void addOtherSizes(productId)}
            />
          ))
        )}
        {query && groups.length > 0 && !closed && (
          <button type="button" onClick={() => setAdding(query.trim())} className="block min-h-[44px] w-full rounded-2xl px-3 py-2.5 text-center text-sm font-medium text-fg-muted hover:bg-accent/[0.03] hover:text-fg">
            <Search size={14} aria-hidden="true" className="mr-1.5 inline-block align-[-2px]" />
            <UiText>Not here? Find it in the shop</UiText>
          </button>
        )}
        {s.unknownItems.length > 0 && (
          <section className="ui-card px-3.5 py-3">
            <h3 className="ui-subheading"><UiText>Found, not in the catalogue</UiText></h3>
            <ul className="mt-1.5 space-y-1 text-sm text-fg-muted">
              {s.unknownItems.map((u, i) => (
                <li key={i}>
                  {u.note}
                  <span className="text-xs text-fg-subtle"> · {u.by ?? "Someone"}, {formatStoreDateTime(u.at)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {lastScanned && !scanning && !closed && (
        <div className="fixed inset-x-4 bottom-[calc(49px+env(safe-area-inset-bottom,0px)+4.5rem)] z-dock mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-fg px-3.5 py-2.5 text-surface shadow-float lg:bottom-24" role="status">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{lastScanned.productName}</p>
            <p className="truncate text-xs opacity-75">
              {variantWords(lastScanned)} · now {figureOf(lastScanned).good}
            </p>
          </div>
          <button type="button" onClick={() => { ops.push(lastScanned.variantId, "good", { delta: -lastScanned.step }); flash(lastScanned.variantId); }} className="flex h-9 items-center gap-1 rounded-full bg-surface/15 px-3 text-sm font-medium" aria-label="One less">
            <Minus size={15} /> 1
          </button>
          <button type="button" onClick={() => setLastScanned(null)} className="text-xs font-medium opacity-75" aria-label="Hide">
            <UiText>OK</UiText>
          </button>
        </div>
      )}

      {/* Bottom bar: undo, found-something and finishing, pinned to the bottom of the page (above the phone tab bar). */}
      {!closed && (
        <div className="fixed inset-x-0 bottom-[calc(49px+env(safe-area-inset-bottom,0px))] z-dock border-t border-line-subtle bg-surface/95 px-4 py-2.5 backdrop-blur-sm lg:sticky lg:bottom-0 lg:-mx-6 lg:mt-4 lg:px-6">
          <div className="mx-auto flex max-w-2xl items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              aria-label="Undo the last tap"
              title="Undo"
              onClick={() => {
                const v = ops.undo();
                if (v) flash(v);
              }}
            >
              <RotateCcw size={17} />
            </Button>
            <Button variant="outline" onClick={() => setAdding(query.trim())} className="px-3" data-testid="count-add-item">
              <Plus size={17} aria-hidden="true" /> <span className="sm:hidden"><UiText>Add</UiText></span>
              <span className="hidden sm:inline"><UiText>Add an item</UiText></span>
            </Button>
            {s.canFinalize ? (
              <Button className="ml-auto flex-1 sm:flex-none" onClick={() => { void ops.flush(); setReviewing(true); }} disabled={countedCount === 0} data-testid={receipt ? "goods-in-check" : undefined}>
                {receipt ? "Check & finish" : "Review & finish"}
              </Button>
            ) : (
              <Button className="ml-auto flex-1 sm:flex-none" variant="outline" onClick={() => { void ops.flush(); router.push(home); }}>
                Done for now
              </Button>
            )}
          </div>
        </div>
      )}

      <TypeSheet
        line={typing}
        figures={typing ? figureOf(typing) : null}
        onClose={() => setTyping(null)}
        onSave={(change) => {
          if (typing) {
            ops.push(typing.variantId, "good", change);
            flash(typing.variantId);
          }
          setTyping(null);
        }}
      />
      <LineSheet
        line={more}
        figures={more ? figureOf(more) : null}
        seesExpected={s.seesExpected}
        onClose={() => setMore(null)}
        onDamaged={(change) => more && ops.push(more.variantId, "damaged", change)}
        onSave={async (input) => {
          if (!more) return;
          await lineSave.mutateAsync({ variantId: more.variantId, input });
          setMore(null);
        }}
        onRemove={async () => {
          if (!more) return;
          try {
            await countApi.removeCountLine(id, more.variantId);
            setMore(null);
            void refresh();
          } catch (err) {
            toast.error(getErrorMessage(err, "Couldn't take it off"));
          }
        }}
      />
      {adding !== null && (
        <CountAddSheet
          sessionId={id}
          kind={s.kind}
          initialQuery={adding}
          online={ops.online}
          onClose={() => setAdding(null)}
          onAdded={(r) => void onAdded(r)}
          onShow={(name) => {
            setAdding(null);
            setCategory(null);
            setQuery(name);
          }}
          onUnknown={(prefill) => {
            setAdding(null);
            setUnknownPrefill(prefill);
            setUnknownOpen(true);
          }}
        />
      )}
      <UnknownItemSheet open={unknownOpen} prefill={unknownPrefill} onClose={() => { setUnknownOpen(false); setUnknownPrefill(""); }} onSave={async (note) => { await countApi.addUnknownItem(id, note); setUnknownOpen(false); void refresh(); toast.success("Noted with this count"); }} />
      {reviewing && receipt && (
        <GoodsInReview
          session={s}
          figures={ops.figures}
          pending={ops.pending}
          onClose={() => setReviewing(false)}
          onDone={() => {
            setReviewing(false);
            void refresh();
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />
      )}
      {reviewing && !receipt && (
        <CountReview
          session={s}
          figures={ops.figures}
          pending={ops.pending}
          onClose={() => setReviewing(false)}
          onRestToZero={(productId) => restToZero(lines.filter((l) => l.productId === productId))}
          onNeedsReason={(ids) => {
            setNeedsReason(new Set(ids));
            setReviewing(false);
            setTab("diff");
          }}
          onFinal={() => {
            setReviewing(false);
            void refresh();
            void qc.invalidateQueries({ queryKey: countApi.countKeys.list });
          }}
        />
      )}
      {focus?.mode === "size" && (
        <CountFocus
          lines={focusLines}
          figures={ops.figures}
          seesExpected={s.seesExpected}
          startAt={focus.at}
          onChange={(variantId, field, change) => ops.push(variantId, field, change)}
          onSwitchMode={() => openFocus("product")}
          onClose={() => setFocus(null)}
        />
      )}
      {focus?.mode === "product" && (
        <CountProductFocus
          products={focusProducts}
          figures={ops.figures}
          seesExpected={s.seesExpected}
          startAt={focus.at}
          otherSizes={s.otherSizes}
          onChange={(variantId, field, change) => ops.push(variantId, field, change)}
          onAddOtherSizes={addOtherSizes}
          onUnknownSize={(name) => {
            setUnknownPrefill(`${name} — size `);
            setUnknownOpen(true);
          }}
          onSwitchMode={() => openFocus("size")}
          onClose={() => setFocus(null)}
        />
      )}
      {scanning && (
        <CameraScanner
          title="Scan to count"
          progressLabel={`${countedCount} / ${lines.length}`}
          progressComplete={countedCount === lines.length}
          feedback={feedback}
          onCode={(c) => void onCode(c)}
          onClose={() => setScanning(false)}
        />
      )}
    </div>
    </CountWordsProvider>
  );
}

function SyncPill({ pending, online }: { pending: number; online: boolean }) {
  if (!pending) return <span className="shrink-0 text-xs text-fg-subtle"><UiText>Saved</UiText></span>;
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium", online ? "bg-accent/[0.05] text-fg-muted" : "bg-warning-soft text-warning-fg")} role="status">
      {online ? <Loader2 size={12} className="motion-safe:animate-spin" aria-hidden="true" /> : <CloudOff size={12} aria-hidden="true" />}
      {online ? `Saving ${pending}` : `${pending} waiting for network`}
    </span>
  );
}

function FinalSummary({ result, onCorrect }: { result: NonNullable<Awaited<ReturnType<typeof countApi.getCountSession>>["result"]>; onCorrect?: () => void }) {
  const short = result.filter((r) => r.difference < 0);
  const over = result.filter((r) => r.difference > 0);
  const waiting = result.filter((r) => r.outcome === "WAITING");
  return (
    <section className="ui-card mb-3 px-4 py-3.5">
      <h2 className="ui-subheading"><UiText>This count is final</UiText></h2>
      <p className="mt-0.5 text-sm text-fg-muted">
        {result.length} items · {result.length - short.length - over.length} matched · {short.length} short · {over.length} over
        {waiting.length > 0 && ` · ${waiting.length} loss${waiting.length === 1 ? "" : "es"} waiting for the owner`}
      </p>
      {onCorrect && (
        <Button variant="outline" size="sm" className="mt-3" onClick={onCorrect}>
          Correct this count
        </Button>
      )}
    </section>
  );
}

function UnknownItemSheet({ open, prefill, onClose, onSave }: { open: boolean; prefill: string; onClose: () => void; onSave: (note: string) => Promise<void> }) {
  const [note, setNote] = useState("");
  useEffect(() => {
    if (open) setNote(prefill);
  }, [open, prefill]);
  const [saving, setSaving] = useState(false);
  if (!open) return null;
  return (
    <Modal open onClose={onClose} title="Found something not in the list" description="Write what it is and how many — it is kept with this count for the owner." widthClassName="max-w-md">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (note.trim().length < 3) return;
          setSaving(true);
          try {
            await onSave(note.trim());
            setNote("");
          } catch (err) {
            toast.error(err instanceof ApiError ? err.message : "Couldn't save");
          } finally {
            setSaving(false);
          }
        }}
      >
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. 3 blue caps without a sticker" aria-label="What you found" maxLength={300} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={saving} disabled={note.trim().length < 3}>
            <CircleHelp size={15} aria-hidden="true" /> Keep note
          </Button>
        </div>
      </form>
    </Modal>
  );
}
