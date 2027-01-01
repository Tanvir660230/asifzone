"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArchiveX, ArrowUp, Download, PhoneCall, Plus, RefreshCw, SearchX, ShoppingBag } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { ListDetail } from "@/components/ui/list-detail";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { Pagination } from "@/components/ui/pagination";
import { toast } from "@/components/ui/toast";
import { ListPage } from "@/components/admin/patterns/list-page";
import { PriceApprovalsWaiting } from "@/components/admin/orders/price-approvals-waiting";
import { OrderDetailPanel } from "@/components/admin/order-detail-panel";
import { OrdersFilterBar } from "@/components/admin/orders/orders-filter-bar";
import { OrdersList } from "@/components/admin/orders/orders-list";
import { OrdersBulkBar } from "@/components/admin/orders/orders-bulk-bar";
import { countArrivals } from "@/components/admin/orders/new-arrivals";
import { PutAwayBar } from "@/components/admin/orders/put-away-bar";
import { PackScanBar } from "@/components/admin/orders/pack-scan-bar";
import { ScheduledBoard } from "@/components/admin/orders/scheduled-board";
import { orderKeys, prefetchOrder, useOrderPermissions } from "@/components/admin/orders/order-domain";
import { useOrderCommands } from "@/components/admin/orders/use-order-commands";
import { useOrdersListState } from "@/components/admin/orders/use-orders-list-state";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import { getErrorMessage } from "@/lib/api-client";
import { formatCount, formatStoreTime } from "@/lib/format";
import { StartCallingButton } from "@/components/admin/softphone/start-calling-button";
import { CallsLiveStrip } from "@/components/admin/softphone/calls-live-strip";
import { MissedCallsCard } from "@/components/admin/softphone/missed-calls-card";
import { rememberOrdersListUrl } from "@/lib/admin/orders-return";

/** The Orders workspace: a live summary line, a filterable list (status tabs, work-queue views), bulk actions and the order
 * drawer. Today's totals live on Home; each view is the same queue object the server counts. Composition only —
 * state lives in useOrdersListState, every command in useOrderCommands, every rule in @clothing-brand/shared / the API. */
export default function OrdersPage() {
  const state = useOrdersListState();
  const perms = useOrderPermissions();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // The drawer's order lives in the URL (`open`), so a refresh or a shared link reopens it.
  const drawerOrderId = state.openOrderId;
  const setDrawerOrderId = (id: string | null) => state.openOrder(id);
  const searchRef = useRef<HTMLInputElement>(null);
  const commands = useOrderCommands({ onOpenOrder: setDrawerOrderId, onPurged: () => setDrawerOrderId(null) });

  // "/" focuses the order search — unless the admin is already typing somewhere. ⌘K stays the console's global search
  // (the top bar shows it), so the two never compete.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      const typing = t?.tagName === "INPUT" || t?.tagName === "TEXTAREA" || t?.tagName === "SELECT" || t?.isContentEditable;
      if (e.key === "/" && !typing) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const { page, pageSize, filterParams } = state;
  // Pages reached from here (Print labels, an order's page, Create order) return to this exact list.
  const searchParams = useSearchParams().toString();
  useEffect(() => rememberOrdersListUrl(`/admin/orders${searchParams ? `?${searchParams}` : ""}`), [searchParams]);
  // Calm refresh: while the admin is down the list, has rows selected or an order open, the rows hold still — a new order
  // arriving would otherwise push the row they are reading. A one-row count keeps polling and offers "N new — show".
  const [scrolledDown, setScrolledDown] = useState(false);
  useEffect(() => {
    const root = document.getElementById("main-content")?.parentElement;
    if (!root) return;
    const onScroll = () => setScrolledDown(root.scrollTop > 240);
    onScroll();
    root.addEventListener("scroll", onScroll, { passive: true });
    return () => root.removeEventListener("scroll", onScroll);
  }, []);
  const holdRows = scrolledDown || selected.size > 0 || Boolean(drawerOrderId);
  const { data, isLoading, isError, error, refetch, isFetching, dataUpdatedAt } = useQuery({
    queryKey: [...orderKeys.list, { page, pageSize, ...filterParams }],
    queryFn: ({ signal }) => adminOrdersApi.listOrders({ page, pageSize, ...filterParams }, { signal }),
    placeholderData: (prev) => prev,
    enabled: state.pageSizeReady,
    // Courier statuses change server-side (webhook, sync cron) — poll so the list stays current. Paused in background tabs,
    // and while the rows are held (above).
    refetchInterval: holdRows ? false : 30_000,
  });
  // Each hold gets its own peek (newest placed first): its first answer is the baseline, later answers count what was
  // placed after it — so an order leaving the view can't cancel out one that arrived.
  const [holdEpoch, setHoldEpoch] = useState(0);
  useEffect(() => {
    if (holdRows) setHoldEpoch((n) => n + 1);
  }, [holdRows]);
  const peekBaseline = useRef<{ epoch: number; newest: string | null } | null>(null);
  const { data: peek } = useQuery({
    queryKey: [...orderKeys.list, "peek", holdEpoch, filterParams],
    queryFn: ({ signal }) =>
      adminOrdersApi.listOrders({ ...filterParams, page: 1, pageSize: 50, sortBy: "createdAt", sortDir: "desc" }, { signal }),
    enabled: holdRows && Boolean(data),
    refetchInterval: 30_000,
  });
  if (peek && peekBaseline.current?.epoch !== holdEpoch) {
    peekBaseline.current = { epoch: holdEpoch, newest: peek.items[0]?.createdAt ?? new Date(0).toISOString() };
  }
  const newInView = holdRows && peek && data ? countArrivals(peekBaseline.current?.newest, peek.items) : 0;
  function showNew() {
    document.getElementById("main-content")?.parentElement?.scrollTo({ top: 0, behavior: "smooth" });
    void refetch();
  }
  const { data: stats, isError: statsError } = useQuery({ queryKey: orderKeys.stats, queryFn: adminOrdersApi.getOrderStats, refetchInterval: 60_000 });
  const [exporting, setExporting] = useState(false);
  const [takingNext, setTakingNext] = useState(false);

  async function takeNext() {
    setTakingNext(true);
    try {
      const { next } = await adminOrdersApi.takeNextConfirmation();
      if (next) state.openOrder(next.orderId);
      else toast.info("Nobody is waiting for a call right now");
    } catch (err) {
      toast.error(getErrorMessage(err, "Couldn't take the next call"));
    } finally {
      setTakingNext(false);
    }
  }

  async function exportCsv() {
    setExporting(true);
    try {
      await adminOrdersApi.downloadOrdersCsv(filterParams);
    } catch (err) {
      toast.error(getErrorMessage(err, "Couldn't export the orders"));
    } finally {
      setExporting(false);
    }
  }

  // A selection only ever refers to rows on screen: a new page/filter clears it, so a bulk action can't hit hidden rows.
  const viewKey = JSON.stringify([page, pageSize, filterParams]);
  useEffect(() => setSelected(new Set()), [viewKey]);

  const items = useMemo(() => data?.items ?? [], [data]);
  const selectedOrders = useMemo(() => items.filter((o) => selected.has(o.id)), [items, selected]);
  const totalPages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 1;

  // Rows that leave the current view (booked out of "Ready to book", moved to another status) can empty this page. Land
  // on the last page that still has rows — never page 1 — and say so.
  const [movedFrom, setMovedFrom] = useState<{ from: number; to: number } | null>(null);
  useEffect(() => {
    if (!data || isFetching || data.items.length > 0 || data.total === 0 || page <= 1) return;
    const last = Math.max(1, Math.ceil(data.total / pageSize));
    if (last >= page) return;
    setMovedFrom({ from: page, to: last });
    state.replacePage(last);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, isFetching, page, pageSize]);
  useEffect(() => {
    if (movedFrom && page !== movedFrom.to) setMovedFrom(null);
  }, [page, movedFrom]);

  // Drawer prev/next steps through the rows currently on screen.
  const drawerIndex = drawerOrderId ? items.findIndex((o) => o.id === drawerOrderId) : -1;
  const [stepAnnouncement, setStepAnnouncement] = useState("");
  const stepDrawer = (offset: number) => {
    const next = drawerIndex === -1 ? undefined : items[drawerIndex + offset];
    if (!next) return;
    state.openOrder(next.id, { step: true });
    setStepAnnouncement(`Order ${next.orderNumber} loaded, ${drawerIndex + offset + 1} of ${items.length}`);
  };
  // ↑/↓ land on an order that's already loaded: warm the neighbours of the one in the drawer.
  const queryClient = useQueryClient();
  const prevId = drawerIndex > 0 ? items[drawerIndex - 1]?.id : undefined;
  const nextId = drawerIndex >= 0 ? items[drawerIndex + 1]?.id : undefined;
  useEffect(() => {
    if (prevId) prefetchOrder(queryClient, prevId);
    if (nextId) prefetchOrder(queryClient, nextId);
  }, [queryClient, prevId, nextId]);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  const allSelected = items.length > 0 && items.every((o) => selected.has(o.id));

  // A failed load must never read as "no orders": with nothing cached it replaces the list; with an older page cached
  // (a failed 30s poll), the rows stay and a marker above them says they may be out of date.
  const empty = isError ? (
    <ErrorState
      title="Couldn't load orders"
      description={getErrorMessage(error, "The server didn't respond — check the connection, then try again.")}
      onRetry={() => void refetch()}
    />
  ) : state.view === "trash" ? (
      <EmptyState icon={ArchiveX} title="Trash is empty" description="Orders moved to Trash appear here." />
    ) : state.hasFilters ? (
      <EmptyState
        icon={SearchX}
        title="No orders match these filters"
        description="Adjust or clear the search and filters."
        action={
          <Button variant="outline" size="sm" onClick={state.clearAll}>
            Clear all filters
          </Button>
        }
      />
    ) : (
      <EmptyState
        icon={ShoppingBag}
        title="No orders yet"
        description="Orders appear here as customers check out, or create one for a phone order."
        action={
          perms.manage ? (
            <Link href="/admin/orders/new" className={buttonVariants({ size: "sm" })}>
              <Plus size={14} /> Create order
            </Link>
          ) : undefined
        }
      />
    );

  return (
    <ListPage
      dense
      titleInBar
      headerClassName="xl:hidden"
      title="Orders"
      description={
        stats
          ? `${formatCount(stats.pending)} pending or confirmed · ${formatCount(stats.needsAttention)} need attention · ${formatCount(stats.todayOrders)} placed today`
          : statsError
            ? "Summary unavailable right now — it retries every minute."
            : "Loading today's summary…"
      }
      action={
        <div className="flex flex-wrap items-center gap-2">
          {perms.exportCsv && (
            <Button
              variant="outline"
              loading={exporting}
              onClick={exportCsv}
              title="Export the current filtered list as CSV"
            >
              {!exporting && <Download size={16} />} Export CSV
            </Button>
          )}
          {perms.manage && (
            <Link href="/admin/orders/new" className={buttonVariants({ variant: "primary" })}>
              <Plus size={16} /> Create order
            </Link>
          )}
        </div>
      }
    >

      <OrdersFilterBar ref={searchRef} state={state} stats={stats} canSeeTrash={perms.trash} canCreate={perms.manage} onExport={perms.exportCsv ? exportCsv : undefined} exporting={exporting} summary={stats ? `${formatCount(stats.todayOrders)} placed today` : statsError ? "Summary unavailable, retrying every minute" : undefined} />

      <PriceApprovalsWaiting />

      {/* Call now (phase 3): one operator per order — "Take next call" claims the next one for 15 minutes and opens it. */}
      {state.queue === "callNow" && perms.manage && (
        <div className="ui-card mt-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0 flex-1 basis-64 space-y-2">
            <CallsLiveStrip />
            <p className="text-sm text-fg-muted">Calling mode shows one customer at a time and moves on by itself. Due callbacks come first, then older and bigger orders; a taken order is yours for 15 minutes.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <StartCallingButton count={stats?.queueCounts.callNow} />
            <Button variant="outline" loading={takingNext} onClick={takeNext} data-testid="take-next-call" className="min-h-[44px]">
              {!takingNext && <PhoneCall size={16} />} Take next call
            </Button>
          </div>
        </div>
      )}

      {state.queue === "callNow" && perms.manage && <MissedCallsCard />}

      {state.queue === "inspectionPending" && perms.returns && <PutAwayBar orderIds={items.map((o) => o.id)} />}

      {/* To pack: the packing table scans each label as it goes on, and that order becomes Packed. */}
      {state.queue === "toPack" && perms.manage && <PackScanBar />}
      {state.queue === "toPack" && (
        <p className="mt-3 text-sm text-fg-muted">
          Printing tonight&apos;s labels?{" "}
          <Link href="/admin/orders/tonight" className="font-medium text-fg underline">
            Tonight&apos;s packing
          </Link>{" "}
          prints only what is in stock and lists the labels printed earlier.
        </p>
      )}

      {isError && data && (
        <div role="status" className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-warning-line bg-warning-soft px-3.5 py-2.5 text-sm text-warning-fg">
          <span>Couldn&apos;t refresh — showing orders as of {formatStoreTime(new Date(dataUpdatedAt))}.</span>
          <Button variant="outline" size="sm" loading={isFetching} onClick={() => void refetch()}>
            {!isFetching && <RefreshCw size={13} />} Retry
          </Button>
        </div>
      )}
      {/* Screen readers hear the result size after every search/filter change (the visible count is per layout). */}
      <p className="sr-only" aria-live="polite">
        {data ? `${formatCount(data.total)} ${data.total === 1 ? "order" : "orders"}` : ""}
      </p>
      {movedFrom && (
        <p role="status" data-testid="orders-page-moved" className="ui-card mt-4 px-3.5 py-2.5 text-sm text-fg-muted">
          Page {movedFrom.from} has no orders left in this view — showing page {movedFrom.to}, the last one.
        </p>
      )}

      {/* "N new — show": floats under the sticky filter bar without moving the rows. */}
      {newInView > 0 && (
        <div className="pointer-events-none sticky top-[calc(var(--density-chrome)+var(--orders-toolbar-h,0px)+0.5rem)] z-sticky flex h-0 justify-center">
          <button
            type="button"
            onClick={showNew}
            data-testid="orders-new-pill"
            className="pointer-events-auto mt-1 inline-flex h-9 items-center gap-1.5 rounded-full bg-fg px-4 text-sm font-medium text-surface shadow-float transition-transform duration-fast active:scale-[0.97]"
          >
            <ArrowUp size={14} aria-hidden="true" />
            {formatCount(newInView)} new {newInView === 1 ? "order" : "orders"} in this view — show
          </button>
        </div>
      )}

      {/* The order opens beside the list on a tablet, in the drawer on phones and desktops. */}
      <ListDetail
        openKey={drawerOrderId}
        onClose={() => {
          setDrawerOrderId(null);
          setStepAnnouncement("");
        }}
        title="Order details"
        widthClassName="max-w-3xl"
        onPrev={() => stepDrawer(-1)}
        onNext={() => stepDrawer(1)}
        prevDisabled={drawerIndex <= 0}
        nextDisabled={drawerIndex === -1 || drawerIndex >= items.length - 1}
        navLabel={drawerIndex !== -1 ? `${drawerIndex + 1} of ${items.length}` : undefined}
        navItemLabel="order"
        announcement={stepAnnouncement}
        list={
          <>
            {/* Scheduled: a board by send day (overdue, today, tomorrow, this week, later) instead of the table. */}
            {state.queue === "onHold" ? (
              <ScheduledBoard canManage={perms.manage} />
            ) : (
            <>
            <OrdersList
              items={items}
              total={data?.total}
              isLoading={isLoading || !state.pageSizeReady}
              density={state.density}
              hiddenColumns={state.hiddenColumns}
              isFetching={isFetching}
              selected={selected}
              onToggle={toggle}
              onToggleAll={() => setSelected(allSelected ? new Set() : new Set(items.map((o) => o.id)))}
              sortBy={state.sortBy}
              sortDir={state.sortDir}
              onSort={state.toggleSort}
              onOpen={setDrawerOrderId}
              openId={drawerOrderId}
              commands={commands}
              perms={perms}
              empty={empty}
            />

            {/* From xl the pages and the history note share one row under the table — the workspace keeps its height for rows. */}
            <div className="xl:flex xl:flex-row-reverse xl:items-center xl:justify-between xl:gap-4">
            <Pagination page={page} totalPages={totalPages} onChange={state.setPage} className="xl:mt-3" />

            {/* The work list leaves finished orders out; say where they went (a search still finds every order). */}
            {filterParams.scope === "active" && (
              <p className="mt-4 text-center text-sm text-fg-muted xl:mt-3 xl:text-left" data-testid="orders-history-hint">
                Finished orders — delivered and settled, or cancelled with nothing left to do — are in{" "}
                <Link href="/admin/orders/history" className="font-medium text-accent underline-offset-2 hover:underline">
                  Order history
                </Link>
                .
              </p>
            )}
            </div>
            </>
            )}
          </>
        }
      >
        {drawerOrderId && <OrderDetailPanel orderId={drawerOrderId} onClose={() => setDrawerOrderId(null)} onOpenOrder={setDrawerOrderId} variant="drawer" />}
      </ListDetail>

      {/* Room for the floating bulk bar, so it never covers the last row or the pagination. */}
      {selectedOrders.length > 0 && <div className="h-28 sm:h-20" aria-hidden="true" />}

      <OrdersBulkBar orders={selectedOrders} view={state.view} commands={commands} perms={perms} onClear={() => setSelected(new Set())} />

      {commands.dialogs}
    </ListPage>
  );
}
