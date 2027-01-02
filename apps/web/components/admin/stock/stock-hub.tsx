"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Boxes, ClipboardCheck, Droplets, Info, PackageOpen, PackagePlus, PauseCircle, Truck, Wallet } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { ModuleTabs } from "@/components/admin/module-tabs";
import { PageHeader } from "@/components/admin/page-header";
import { useCapabilities } from "@/hooks/use-capability";
import { writeStockQuery } from "@/components/admin/stock/stock-url";
import { useSearchInUrl } from "@/hooks/use-search-in-url";
import { useMediaQuery } from "@/hooks/use-media-query";
import { ApiError, getErrorMessage } from "@/lib/api-client";
import * as financeApi from "@/lib/api/finance";
import * as stockApi from "@/lib/api/stock";
import * as purchasingApi from "@/lib/api/purchasing";
import type { StockProblem, StockPurchase } from "@/lib/api/stock";
import { getStockActivity, getStockToday, retryAutoFill, smartKeys, type StockListItem, getStockGlance, listStockItems } from "@/lib/api/stock-smart";
import { cn } from "@/lib/utils";
import { SegmentedControl } from "@/components/ui/tabs";
import { formatBookDate, formatPrice, formatPriceWhole } from "@/lib/format";
import { ApprovalSheet } from "./approval-sheet";
import { BatchFillSheet } from "./batch-fill-sheet";
import { BoughtSheet, type BoughtStart } from "./bought-sheet";
import { ExpectedOrders } from "./expected-orders";
import { BuyPlanSheet } from "./buy-plan-sheet";
import { CountedSheet } from "./counted-sheet";
import { FilledSheet } from "./filled-sheet";
import { GuidedCount } from "./guided-count";
import { ActivityPanel } from "./activity-panel";
import { ItemPanel, ItemRail, type ItemActions } from "./item-panel";
import { StockSearchBox, type QuickAction } from "./stock-search-box";
import { PolicySheet } from "./policy-sheet";
import { SizeGrid } from "./size-grid";
import { StockDays } from "./stock-days";
import { StockGlanceCard } from "./stock-glance-card";
import { StockList } from "./stock-list";
import { TodayList } from "./today-list";
import { TraceSheet } from "./trace-sheet";
import type { ProductGroup } from "./stock-shared";
import { byProduct, num } from "./stock-shared";
import { ProblemAlert } from "./stock-problem";
import { PermissionState } from "@/components/admin/permission-state";
import { DataHealthBadge } from "./data-health";
import { UiText } from "@/components/ui/ui-text";

type Sheet = "bought" | "reorder" | "filled" | "batch-fill" | "counted" | "guided-count" | null;
const GO_LIVE = "Stock costing starts at go-live";

/** /admin/stock (docs/STOCK_HUB.md §7): Today — what to fill, reorder, count and approve — then every item in one
 * searchable list, sorted by what needs doing. A row opens the item; an attar size goes on to its trace. */
/** Who is owed, most first: "YG Fashion ৳10,890 · 2 more". */
function supplierLine(a: purchasingApi.PayablesAgeing): string {
  const open = a.suppliers.filter((s) => s.balance !== 0).sort((x, y) => Math.abs(y.balance) - Math.abs(x.balance));
  if (!open.length) return "Nothing to pay";
  const first = open[0]!;
  return [`${first.supplier.displayName}${open.length > 1 ? ` ${formatPriceWhole(first.balance)}` : ""}`, open.length > 1 ? `${open.length - 1} more` : null, a.totals.overdue > 0 ? `${formatPriceWhole(a.totals.overdue)} overdue` : null].filter(Boolean).join(" · ");
}

export function StockHub() {
  const { can, ready } = useCapabilities();
  const allowed = can("inventory.view");
  const showCost = can("costing.view");
  const overview = useQuery({ queryKey: stockApi.stockKeys.overview(), queryFn: stockApi.getStockOverview, enabled: allowed });
  const today = useQuery({ queryKey: smartKeys.today(), queryFn: getStockToday, enabled: allowed });
  const purchasesQ = useQuery({ queryKey: stockApi.stockKeys.purchases(), queryFn: () => stockApi.listStockPurchases(20), enabled: allowed && can("purchasing.view") });
  const expectedQ = useQuery({ queryKey: stockApi.stockKeys.expected(), queryFn: stockApi.listExpectedOrders, enabled: allowed && Boolean(overview.data?.costingActive) && can("purchasing.view") });
  const [sheet, setSheet] = useState<Sheet>(null);
  const [finishing, setFinishing] = useState<StockPurchase | null>(null);
  const [policyFor, setPolicyFor] = useState<{ product: ProductGroup; filled: boolean } | null>(null);
  const [traceOf, setTraceOf] = useState<stockApi.StockItem | null>(null);
  const [itemOf, setItemOf] = useState<StockListItem | null>(null);
  const [approvalOf, setApprovalOf] = useState<string | null>(null);
  const [boughtStart, setBoughtStart] = useState<BoughtStart | null>(null);
  const qc = useQueryClient();
  const retryFill = useMutation({
    mutationFn: retryAutoFill,
    onSuccess: () => { toast.success("Bottles recorded as filled"); void qc.invalidateQueries({ queryKey: stockApi.stockKeys.all }); },
    onError: (e) => toast.error(getErrorMessage(e, "The fill still couldn't be recorded")),
  });
  const glance = useQuery({ queryKey: smartKeys.glance(14), queryFn: () => getStockGlance(14), enabled: allowed });
  const owedQ = useQuery({ queryKey: purchasingApi.payablesKeys.ageing(), queryFn: purchasingApi.payablesAgeing, enabled: allowed && can("ap.view"), retry: false });
  const activity = useQuery({ queryKey: smartKeys.activity(30), queryFn: () => getStockActivity(30), enabled: allowed });
  // the search lives in the URL (?q=) beside the list's filters
  const params = useSearchParams();
  const router = useRouter();
  const inUrl = params.get("q") ?? "";
  const debouncedSearch = inUrl.trim();
  // Written as typed: trimming here would take back the space between two words.
  const [search, setSearch] = useSearchInUrl(inUrl, (q) => writeStockQuery((next) => (q ? next.set("q", q) : next.delete("q"))));
  // Two columns (the list beside the item / activity) activate from 1280px (laptop) and widen at 1440px+ via .ui-stock-workspace.
  const wide = useMediaQuery("(min-width: 1280px)");
  const [phoneView, setPhoneView] = useState<"stock" | "activity">("stock");
  const [countFor, setCountFor] = useState<string[] | null>(null);
  // ?bought=<variant> / ?count=<variant> (from Materials' row actions) open that sheet once the overview is in, then
  // leave the URL so a reload doesn't open it again
  // (?bought=new / ?fill=1 from Production home open an empty Record purchase / Filled bottles)
  const deepLink = params.get("bought") ?? params.get("count") ?? params.get("fill");
  const deepLinkKind = params.get("bought") ? "bought" : params.get("count") ? "count" : "fill";
  useEffect(() => {
    if (!deepLink || !overview.data) return;
    writeStockQuery((next) => ["bought", "count", "fill"].forEach((k) => next.delete(k)));
    // Record purchase works before go-live too (blueprint P1.4 simple mode); fills and counts wait for it
    if (!overview.data.costingActive && deepLinkKind !== "bought") { toast.info(GO_LIVE); return; }
    if (deepLinkKind === "bought") { setBoughtStart(deepLink === "new" ? null : { supplierName: null, lines: [{ variantId: deepLink, qty: 1, lastUnitCost: null }] }); setSheet("bought"); }
    else if (deepLinkKind === "fill") setSheet("filled");
    else { setCountFor([deepLink]); setSheet("guided-count"); }
  }, [deepLink, deepLinkKind, overview.data]);
  // ?open=filled|bought|counted opens that sheet once the stock has loaded — Finance's old Quick refill address lands
  // on Filled bottles this way (admin audit phase 3).
  const opened = useRef(false);
  useEffect(() => {
    const want = params.get("open");
    if (opened.current || !overview.data || (want !== "filled" && want !== "bought" && want !== "counted")) return;
    if (!overview.data.costingActive && want !== "bought") return;
    opened.current = true;
    setSheet(want === "filled" && today.data?.fill ? "batch-fill" : want);
  }, [params, overview.data, today.data]);

  const data = overview.data;
  const live = data?.costingActive ?? false;

  // At-a-glance stock health metrics derived from overview + expected deliveries (zero extra network calls).
  const health = useMemo(() => {
    if (!data) return null;
    const all = data.groups.flatMap((g) => g.items.map((i) => ({ ...i, group: g.key })));
    let finishedVal = 0;
    let materialVal = 0;
    let idleCount = 0;
    let idleValue = 0;
    for (const i of all) {
      if (i.value !== null) {
        if (i.group === "MATERIAL") materialVal += i.value;
        else finishedVal += i.value;
      }
      if (i.group !== "FILL_TO_ORDER" && i.stock > 0 && (i.usedPerDay ?? 0) <= 0 && i.reserved === 0) {
        idleCount++;
        if (i.value !== null) idleValue += i.value;
      }
    }
    const expectedOrders = expectedQ.data?.orders ?? [];
    const expectedTotal = expectedOrders.reduce((s, o) => s + o.total, 0);
    const expectedUnits = expectedOrders.reduce((s, o) => s + o.remaining, 0);
    return {
      totalItems: all.length,
      finishedVal,
      materialVal,
      idleCount,
      idleValue,
      expectedCount: expectedOrders.length,
      expectedTotal,
      expectedUnits,
    };
  }, [data, expectedQ.data]);

  const waits = glance.data?.attention;
  const attention = { fill: waits?.owed ?? 0, out: waits?.out ?? 0, low: waits?.low ?? 0 };
  const attentionCount = attention.fill + attention.out + attention.low;

  if (ready && !allowed) return <div><ModuleTabs /><PermissionState icon={Boxes} page="Stock" /></div>;

  const purchases = purchasesQ.data?.purchases ?? [];
  const incomplete = purchases.filter((p) => !p.complete);
  const groupOf = (key: stockApi.StockGroupKey) => data?.groups.find((g) => g.key === key)?.items ?? [];
  const actions = [
    { key: "bought" as const, label: "Record purchase", icon: PackagePlus, allowed: can("purchasing.receive"), variant: "primary" as const },
    { key: "filled" as const, label: "Filled bottles", icon: Droplets, allowed: can("manufacturing.view") && groupOf("FILL_TO_ORDER").length > 0, variant: "outline" as const },
    { key: "counted" as const, label: "Count", icon: ClipboardCheck, allowed: can("inventory.adjust"), variant: "outline" as const },
  ].filter((a) => a.allowed);

  function jumpToList(nextOpts: { status?: string; idle?: boolean; sort?: string; kind?: string }) {
    setSearch("");
    writeStockQuery((next) => {
      next.delete("q");
      if (nextOpts.status && nextOpts.status !== "ALL") next.set("status", nextOpts.status);
      else next.delete("status");
      if (nextOpts.kind && nextOpts.kind !== "ALL") next.set("kind", nextOpts.kind);
      else next.delete("kind");
      if (nextOpts.idle) next.set("idle", "1");
      else next.delete("idle");
      if (nextOpts.sort && nextOpts.sort !== "urgency") next.set("sort", nextOpts.sort);
      else next.delete("sort");
    });
    if (!wide) setPhoneView("stock");
    requestAnimationFrame(() => document.getElementById("stock-all")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  const activeStatusParam = params.get("status") ?? "ALL";
  const activeIdleParam = params.get("idle") === "1";

  /** A size tapped in the size table: the same item panel the list opens. */
  async function openSize(sku: string, variantId: string) {
    try {
      const found = (await qc.fetchQuery({ queryKey: smartKeys.list({ q: sku, limit: 20 }), queryFn: () => listStockItems({ q: sku, limit: 20 }), staleTime: 15_000 })).items.find((i) => i.variantId === variantId);
      if (found) setItemOf(found);
    } catch (e) {
      toast.error(getErrorMessage(e, "That size couldn't be opened"));
    }
  }

  /** The one thing to do with an item, from the search box or the item itself. */
  function doAction(i: StockListItem, a: QuickAction) {
    if (!live && a !== "reorder") { toast.info(GO_LIVE); return; }
    if (a === "fill") setSheet(today.data?.fill ? "batch-fill" : "filled");
    else if (a === "reorder") { setBoughtStart({ supplierName: null, lines: [{ variantId: i.variantId, qty: Math.max(1, i.reorder?.suggested ?? 1), lastUnitCost: null }] }); setSheet("bought"); }
    else { setCountFor([i.variantId]); setSheet("guided-count"); }
  }
  const itemActions = (i: StockListItem): ItemActions => ({
    onTrace: () => { setTraceOf(i); if (!wide) setItemOf(null); },
    onPolicy: can("inventory.adjust") ? () => {
      const filled = byProduct(groupOf("FILL_TO_ORDER")).find((p) => p.productId === i.productId);
      const product = filled ?? byProduct(groupOf("FINISHED")).find((p) => p.productId === i.productId);
      if (product) { setPolicyFor({ product, filled: Boolean(filled) }); if (!wide) setItemOf(null); }
    } : undefined,
    onFill: live && can("manufacturing.view") ? () => doAction(i, "fill") : undefined,
    onReorder: can("purchasing.receive") ? () => doAction(i, "reorder") : undefined,
    onCount: live && can("inventory.adjust") ? () => doAction(i, "count") : undefined,
  });

  const summary = data ? [
    // before costing is live there is no value to show (not ৳0; the Stock value tile says so, not repeated here); after, pieces without a cost are said, not hidden
    data.totalValue !== null && data.costingActive ? `${formatPriceWhole(data.totalValue)} at cost` : null,
    data.costingActive && data.unvalued && data.unvalued.pieces > 0 ? `${num(data.unvalued.pieces)} pcs without a cost` : null,
    data.lastCount ? `Last counted ${formatBookDate(data.lastCount)}` : "Not counted here yet",
  ].filter(Boolean).join(" · ") : " ";

  return (
    <div className="space-y-8 max-sm:space-y-4">
      <div>
        <ModuleTabs />
        <PageHeader
          title="Stock"
          className="mb-0"
          description={<span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span data-testid="stock-summary" className="tabular-nums"><UiText>{summary}</UiText></span><DataHealthBadge canFix={can("inventory.approve")} /></span>}
          descriptionOnPhone
          action={actions.length ? (
            <>
              {can("purchasing.receive") && (
                // Count delivery (goods in): a delivery counted in on the phone, item by item, before the price is known; Record purchase
                // adds what was paid. Names from the design programme 2026-12-24 (ChatGPT consultation 4): one flow, two steps.
                <Button variant="outline" className="hidden sm:inline-flex" onClick={() => router.push("/admin/stock/goods-in")} data-testid="stock-action-goods-in">
                  <PackageOpen className="h-4 w-4" aria-hidden="true" /> Count delivery
                </Button>
              )}
              {actions.map((a) => (
                <Button
                  key={a.key}
                  variant={a.variant}
                  disabled={!data || (!live && a.key !== "bought")}
                  title={data && !live && a.key !== "bought" ? GO_LIVE : undefined}
                  aria-describedby={data && !live && a.key !== "bought" ? "stock-golive" : undefined}
                  onClick={() => setSheet(a.key === "filled" && today.data?.fill ? "batch-fill" : a.key)}
                  data-testid={`stock-action-${a.key}`}
                >
                  <a.icon className="h-4 w-4" aria-hidden="true" /> <UiText>{a.label}</UiText>
                </Button>
              ))}
            </>
          ) : undefined}
        />
      </div>

      {/* Before go-live: one quiet pill instead of a banner over the page every day (design programme 2026-12-24); the why opens
          on a tap. */}
      {data && !live && (
        <details id="stock-golive" data-testid="stock-golive" className="group -mt-4 max-sm:-mt-1">
          <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-full border border-info-line bg-info-soft px-3 text-sm text-info-fg [&::-webkit-details-marker]:hidden">
            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="max-sm:hidden"><UiText>{GO_LIVE}</UiText></span>
            <span className="sm:hidden"><UiText>Costing starts at go-live</UiText></span>
            <span className="whitespace-nowrap font-medium underline underline-offset-2"><UiText>Why?</UiText></span>
          </summary>
          <p className="mt-2 max-w-2xl text-sm text-fg-muted"><UiText>Fills and counts are recorded here once the stock has been counted and valued. Record purchase can be recorded now: the stock goes in and what was paid is kept for the books. Until then, the figures below are what the shop has now.</UiText></p>
        </details>
      )}

      {incomplete.map((p) => (
        <Alert
          key={p.id}
          variant="warning"
          title="A purchase isn't finished"
          action={can("purchasing.receive") ? <Button size="sm" variant="outline" onClick={() => setFinishing(p)} data-testid="stock-finish-open">Finish</Button> : undefined}
        >
          <span data-testid="stock-incomplete">
            {formatBookDate(p.date)}, {p.supplier.name}{p.total !== null ? `, ${formatPrice(p.total)}` : ""}: stopped at {p.pendingStep ? stockApi.PENDING_STEP_LABEL[p.pendingStep] : "the last step"}. The goods and money are right once it&apos;s finished.
          </span>
        </Alert>
      ))}

      {overview.isLoading || (!ready && !data) ? (
        <div className="space-y-8 max-sm:space-y-4" aria-busy="true" aria-label="Loading stock">
          {[0, 1, 2].map((k) => (
            <div key={k} className="space-y-3">
              <Skeleton className="h-6 w-40" />
              <Skeleton className="h-48 w-full rounded-xl" />
            </div>
          ))}
        </div>
      ) : overview.isError ? (
        <ErrorState title="Stock couldn't be loaded" description={getErrorMessage(overview.error, "Check your connection and try again.")} onRetry={() => overview.refetch()} variant="bordered" />
      ) : data ? (
        <>
          {health && (
            <section aria-label="Stock health summary" className="space-y-3" data-testid="stock-kpi-strip">
              <StockGlanceCard
                glance={glance.data}
                isLoading={glance.isLoading}
                isError={glance.isError}
                onRetry={() => glance.refetch()}
                books={showCost && data.costingActive && data.totalValue !== null ? { total: data.totalValue, goods: health.finishedVal, materials: health.materialVal } : null}
                onWorth={() => jumpToList({ sort: "value_desc" })}
              />
              <div className="ui-stock-kpi-grid">
                <button
                  type="button"
                  onClick={() => jumpToList({ status: attention.fill > 0 ? "NEEDS_FILL" : attention.out > 0 ? "OUT" : attention.low > 0 ? "LOW" : "ALL" })}
                  data-active={["NEEDS_FILL", "OUT", "LOW"].includes(activeStatusParam) ? "true" : undefined}
                  className="ui-stock-kpi ui-stock-kpi-interactive"
                >
                  <div className="ui-stock-kpi-head">
                    <span className="ui-stock-kpi-label"><UiText>Needs attention</UiText></span>
                    <span
                      className={cn(
                        "ui-stock-kpi-icon",
                        attention.out > 0 ? "bg-danger-100 text-danger-fg" : attentionCount > 0 ? "bg-warning-100 text-warning-fg" : "bg-success-100 text-success-fg",
                      )}
                      aria-hidden="true"
                    >
                      <AlertTriangle className="h-4 w-4" />
                    </span>
                  </div>
                  <p className="ui-stock-kpi-value">{waits ? attentionCount.toLocaleString("en-US") : "—"}</p>
                  <p className="ui-stock-kpi-sub">
                    <UiText>{!waits ? "Checking" : attentionCount === 0
                      ? "All items healthy"
                      : [
                          attention.out ? `${attention.out} out` : null,
                          attention.low ? `${attention.low} low` : null,
                          attention.fill ? groupOf("FILL_TO_ORDER").length > 0 ? `${attention.fill} to fill` : `${attention.fill} owed` : null,
                        ].filter(Boolean).join(" · ")}</UiText>
                  </p>
                </button>

                {owedQ.data && (
                  <Link href="/admin/finance/payables" className="ui-stock-kpi ui-stock-kpi-interactive" data-testid="stock-supplier-due">
                    <div className="ui-stock-kpi-head">
                      <span className="ui-stock-kpi-label"><UiText>{owedQ.data.totals.balance < 0 ? "Paid ahead to suppliers" : "You owe suppliers"}</UiText></span>
                      <span className={cn("ui-stock-kpi-icon", owedQ.data.totals.overdue > 0 && "bg-warning-100 text-warning-fg")} aria-hidden="true"><Wallet className="h-4 w-4" /></span>
                    </div>
                    <p className="ui-stock-kpi-value">{formatPriceWhole(Math.abs(owedQ.data.totals.balance))}</p>
                    <p className="ui-stock-kpi-sub"><UiText>{supplierLine(owedQ.data)}</UiText></p>
                  </Link>
                )}

                {health.expectedCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => document.getElementById("expected-title")?.scrollIntoView({ behavior: "smooth", block: "start" })}
                    className="ui-stock-kpi ui-stock-kpi-interactive"
                  >
                    <div className="ui-stock-kpi-head">
                      <span className="ui-stock-kpi-label"><UiText>Incoming deliveries</UiText></span>
                      <span className="ui-stock-kpi-icon bg-accent/10 text-accent" aria-hidden="true"><Truck className="h-4 w-4" /></span>
                    </div>
                    <p className="ui-stock-kpi-value">{health.expectedCount.toLocaleString("en-US")}</p>
                    <p className="ui-stock-kpi-sub">
                      <UiText>{showCost && health.expectedTotal > 0 ? `${formatPriceWhole(health.expectedTotal)} · ${health.expectedUnits.toLocaleString("en-US")} units` : `${health.expectedUnits.toLocaleString("en-US")} units on the way`}</UiText>
                    </p>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => jumpToList({ idle: !activeIdleParam, sort: !activeIdleParam && showCost ? "value_desc" : "urgency" })}
                    data-active={activeIdleParam ? "true" : undefined}
                    className="ui-stock-kpi ui-stock-kpi-interactive"
                  >
                    <div className="ui-stock-kpi-head">
                      <span className="ui-stock-kpi-label"><UiText>Idle stock (30d)</UiText></span>
                      <span className={cn("ui-stock-kpi-icon", health.idleCount > 0 && "bg-warning-100 text-warning-fg")} aria-hidden="true"><PauseCircle className="h-4 w-4" /></span>
                    </div>
                    <p className="ui-stock-kpi-value">{showCost && health.idleValue > 0 ? formatPriceWhole(health.idleValue) : health.idleCount.toLocaleString("en-US")}</p>
                    <p className="ui-stock-kpi-sub">
                      <UiText>{health.idleCount > 0 ? `${health.idleCount} ${health.idleCount === 1 ? "item" : "items"} with zero 30d use` : "Everything is moving"}</UiText>
                    </p>
                  </button>
                )}
              </div>

              {health.expectedCount > 0 && health.idleCount > 0 && !activeIdleParam && !search.trim() && (
                <div className="ui-stock-idle-banner" data-testid="stock-idle-banner">
                  <span className="flex items-center gap-2 text-fg">
                    <PauseCircle className="h-4 w-4 shrink-0 text-warning-fg" aria-hidden="true" />
                    <span className="tabular-nums">
                      {showCost && health.idleValue > 0
                        ? <><b className="font-semibold">{formatPriceWhole(health.idleValue)}</b> tied up in {health.idleCount} idle {health.idleCount === 1 ? "item" : "items"} (no use in 30 days)</>
                        : <>{health.idleCount} stock {health.idleCount === 1 ? "item has" : "items have"} had no use in 30 days</>}
                    </span>
                  </span>
                  <Button size="sm" variant="outline" onClick={() => jumpToList({ idle: true, sort: showCost ? "value_desc" : "stock_asc" })}>
                    Review idle stock
                  </Button>
                </div>
              )}
            </section>
          )}

          <StockSearchBox value={search} onChange={setSearch} onOpen={setItemOf} onAction={(i, a) => doAction(i, a)} />
          {!wide && (
            <SegmentedControl aria-label="View" size="md" value={phoneView} onChange={setPhoneView} options={[{ value: "stock", label: "Stock", testId: "stock-view-stock" }, { value: "activity", label: "Activity", testId: "stock-view-activity" }]} />
          )}
          <div className="ui-stock-workspace">
            <div className={cn("min-w-0 space-y-8 max-sm:space-y-4", !wide && phoneView !== "stock" && "hidden")}>
              {!search.trim() && (
                <TodayList
                  data={today.data}
                  done={activity.data?.today}
                  isLoading={today.isLoading}
                  isError={today.isError}
                  onRetry={() => today.refetch()}
                  // buying needs no costing: the buy list works before go-live too
                  actions={live ? {
                    onFill: can("manufacturing.view") ? () => setSheet("batch-fill") : undefined,
                    onReorder: can("purchasing.receive") ? () => setSheet("reorder") : undefined,
                    onCount: can("inventory.adjust") ? () => { setCountFor(null); setSheet("guided-count"); } : undefined,
                    onApproval: setApprovalOf,
                    onRetryFill: can("manufacturing.approve") ? (id) => retryFill.mutate(id) : undefined,
                  } : { onReorder: can("purchasing.receive") ? () => setSheet("reorder") : undefined }}
                />
              )}
              {!search.trim() && live && can("purchasing.view") && <ExpectedOrders canReceive={can("purchasing.receive")} canPay={can("finance.transact")} />}
              {!search.trim() && glance.data && glance.data.products.length > 0 && <SizeGrid products={glance.data.products} showCost={showCost} onOpen={openSize} />}
              <StockList
                hasFillToOrder={groupOf("FILL_TO_ORDER").length > 0}
                showCost={showCost}
                q={debouncedSearch}
                selectedId={wide ? itemOf?.variantId ?? null : null}
                onOpen={setItemOf}
                onQuickAction={(i, a) => doAction(i, a)}
              />
            </div>
            {/* the side column: the item being looked at, else what happened */}
            <aside className={cn("ui-stock-rail", !wide && phoneView !== "activity" && "hidden")}>
              {wide && itemOf ? (
                <ItemRail item={itemOf} showCost={showCost} canAdjust={can("inventory.adjust")} actions={itemActions(itemOf)} onClose={() => setItemOf(null)} />
              ) : (
                <div className="space-y-8 max-sm:space-y-6">
                  {glance.data && <StockDays days={glance.data.days} today={glance.data.today} />}
                  <ActivityPanel />
                </div>
              )}
            </aside>
          </div>
        </>
      ) : null}

      {data && sheet === "bought" && <BoughtSheet overview={data} purchases={purchases} canOwnerMoney={can("finance.sensitive")} canEditCatalog={can("catalog.manage")} canOrder={can("purchasing.manage")} start={boughtStart ?? undefined} onClose={() => { setSheet(null); setBoughtStart(null); }} />}
      {sheet === "reorder" && (
        <BuyPlanSheet canEditSettings={can("inventory.adjust")} onRecord={(s) => { setBoughtStart(s); setSheet("bought"); }} onClose={() => setSheet(null)} />
      )}
      {data && sheet === "filled" && <FilledSheet overview={data} canFill={can("manufacturing.approve")} onClose={() => setSheet(null)} />}
      {data && sheet === "batch-fill" && today.data?.fill && <BatchFillSheet overview={data} fill={today.data.fill} canFill={can("manufacturing.approve")} onSingle={() => setSheet("filled")} onClose={() => setSheet(null)} />}
      {data && sheet === "counted" && <CountedSheet overview={data} onClose={() => setSheet(null)} />}
      {data && sheet === "guided-count" && (countFor ?? today.data?.count?.due.map((d) => d.variantId)) && (
        <GuidedCount overview={data} due={countFor ?? today.data!.count!.due.map((d) => d.variantId)} showCost={showCost} onClose={() => { setSheet(null); setCountFor(null); }} />
      )}
      {policyFor && <PolicySheet product={policyFor.product} filled={policyFor.filled} onClose={() => setPolicyFor(null)} />}
      {traceOf && <TraceSheet item={traceOf} showCost={showCost} onClose={() => setTraceOf(null)} />}
      {itemOf && !wide && <ItemPanel item={itemOf} showCost={showCost} canAdjust={can("inventory.adjust")} actions={itemActions(itemOf)} onClose={() => setItemOf(null)} />}
      {approvalOf && <ApprovalSheet id={approvalOf} canDecide={can("inventory.approve")} onClose={() => setApprovalOf(null)} />}
      {finishing && <FinishDialog purchase={finishing} canOwnerMoney={can("finance.sensitive")} onClose={() => setFinishing(null)} />}
    </div>
  );
}

/** Finishes a purchase that stopped part-way — from the same account, or (nothing paid yet) another one. */
function FinishDialog({ purchase, canOwnerMoney, onClose }: { purchase: StockPurchase; canOwnerMoney: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const accountsQ = useQuery({ queryKey: financeApi.financeKeys.accounts(), queryFn: financeApi.listFinancialAccounts, retry: (n, e) => !(e instanceof ApiError && e.status === 403) && n < 2 });
  const accounts = (accountsQ.data?.financialAccounts ?? []).filter((a) => a.isActive && ["CASH", "BANK", "MOBILE_WALLET"].includes(a.kind) && !a.name.endsWith("— own money"));
  const [from, setFrom] = useState("");
  const [problem, setProblem] = useState<StockProblem | null>(null);
  const finish = useMutation({
    mutationFn: () => stockApi.finishStockPurchase(purchase.id, from === "" ? {} : { paidFrom: from === "owner" ? { ownerPocket: true, funding: "CAPITAL" } : from === "owner-repay" ? { ownerPocket: true, funding: "REIMBURSE" } : { financialAccountId: from } }),
    onSuccess: () => {
      toast.success("Purchase finished");
      void qc.invalidateQueries({ queryKey: stockApi.stockKeys.all });
      void qc.invalidateQueries({ queryKey: ["finance"] });
      onClose();
    },
    onError: (e) => setProblem(stockApi.describeStockError(e, "The purchase couldn't be finished")),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="Finish the purchase"
      description={`${formatBookDate(purchase.date)}, ${purchase.supplier.name}${purchase.total !== null ? `, ${formatPrice(purchase.total)}` : ""}`}
      widthClassName="max-w-md"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={finish.isPending} onClick={() => finish.mutate()} data-testid="stock-finish-save">Finish purchase</Button></>}
    >
      <div className="space-y-4">
        {problem && <ProblemAlert problem={problem} />}
        <p className="text-sm text-fg-muted">It stopped at {purchase.pendingStep ? stockApi.PENDING_STEP_LABEL[purchase.pendingStep] : "the last step"}. Finishing runs the steps that are left.</p>
        <Field htmlFor="finish-from" label="Paid from" hint="Another account can be chosen only while nothing has been paid for it.">
          <Select id="finish-from" value={from} onChange={(e) => setFrom(e.target.value)} disabled={accountsQ.isLoading}>
            <option value="">As before: {!purchase.paidFrom ? "not chosen yet" : purchase.paidFrom.kind === "OWNER" ? (purchase.paidFrom.funding === "REIMBURSE" ? "owner's own money, to repay" : "owner's own money, as capital") : purchase.paidFrom.name}</option>
            {canOwnerMoney && purchase.paidFrom?.kind !== "OWNER" && <option value="owner-repay"><UiText>Owner&apos;s own money — to repay later</UiText></option>}
            {canOwnerMoney && purchase.paidFrom?.kind !== "OWNER" && <option value="owner"><UiText>Owner&apos;s own money — put in as capital</UiText></option>}
            {accounts.filter((a) => a.id !== purchase.paidFrom?.financialAccountId).map((a) => <option key={a.id} value={a.id}>{a.name} ({formatPrice(a.currentBalance)})</option>)}
          </Select>
        </Field>
      </div>
    </Modal>
  );
}

