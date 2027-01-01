"use client";

import { forwardRef, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CalendarClock, Camera, ChevronDown, Download, Plus, SlidersHorizontal, Users, X } from "lucide-react";
import {
  BD_DISTRICTS_BY_DIVISION,
  BD_DIVISIONS,
  COURIER_DELIVERY_STATUSES,
  ORDER_QUEUE_IDS,
  paymentMethodEnum,
  paymentStatusEnum,
  type BdDivision,
  type OrderQueueId,
  type OrderStatus,
  type PaymentMethod,
  type PaymentStatus,
} from "@clothing-brand/shared";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover } from "@/components/ui/popover";
import { SearchInput } from "@/components/ui/search-input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Select } from "@/components/ui/select";
import { SegmentedControl } from "@/components/ui/tabs";
import { HScrollShadow } from "@/components/ui/h-scroll-shadow";
import { chipBase, chipOff, chipOn } from "@/components/admin/filters/chip-styles";
import { PageSizeSelect } from "@/components/admin/page-size-select";
import { CameraScanner, type CameraFeedback } from "@/components/admin/parcel-scans/camera-scanner";
import { resolveCode } from "@/lib/api/parcel-scans";
import { SaveViewButton, applyQuery, currentViewQuery, useSavedViews } from "@/components/admin/filters";
import type { OrderStats } from "@/lib/api/admin-orders";
import { courierStatusLabel, formatCount, orderStatusShortLabel, paymentStatusLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useMediaQuery } from "@/hooks/use-media-query";
import { ORDER_STATUSES } from "./order-domain";
import { type OrdersListState } from "./use-orders-list-state";
import { OrdersDisplayMenu } from "./orders-display-menu";
import { useStickyToolbarHeight } from "./use-sticky-toolbar";
import { ALL_BD_DISTRICTS, ORDER_QUEUE_LABELS, paymentMethodLabel } from "./order-filters";
import { DATE_PRESETS, activeDatePreset, datePresetRange } from "./date-presets";
import { todayLocal } from "@/lib/datetime-local";
const FIRST_OUTCOME_STATUS: OrderStatus = "DELIVERED";
/** Queues that mean "a person has to act" — the rest (COD, cancelled/returned) are only slices of the list. */
const QUEUE_NEEDS_PERSON = new Set<string>(["needsAction", "callNow", "confirmEscalated", "inspectionPending", "scanDiscrepancy", "stuckInTransit", "returnOverdue", "deliveredUnpaid", "followUpDue", "codPendingStale", "readyToBook", "toPack", "handoverPending", "courierIssue", "cancelledButPaid", "refundDue"]);

export function CountBadge({ value, inverted }: { value: number | undefined; inverted?: boolean }) {
  if (value === undefined) return null;
  return <span className={cn("tabular-nums", inverted ? "text-accent-fg/80" : "text-fg-muted")}>{formatCount(value)}</span>;
}

/** Status tabs: plain text, the selected ones on a soft grey capsule — colour stays in the table's status column. */
// Focus uses the global :focus-visible outline (DESIGN_SYSTEM §5.4) — a 40% ring was too faint to see (2.6:1).
/** Status pills: the console's one filter chip (components/admin/filters/chip-styles.ts). */
export const tabBase = chipBase;
export const tabOn = chipOn;
export const tabOff = chipOff;

/** Views (work queues): white capsules; a queue that needs a person and has work in it shows an amber dot. */
const viewBase = "flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors duration-fast ease-smooth";
const viewOff = "border-line bg-surface text-fg hover:border-line-strong";
const viewOn = "border-accent bg-accent text-accent-fg";

interface OrdersFilterBarProps {
  state: OrdersListState;
  stats: OrderStats | undefined;
  canSeeTrash: boolean;
  /** Phones: the page header's actions live here (Create beside the search, Export in the filter sheet). */
  canCreate?: boolean;
  onExport?: () => void;
  exporting?: boolean;
  /** Laptops and up (xl): a short live line at the end of the views row ("12 placed today"). */
  summary?: string;
}

/** Sticky control zone of the Orders list. Stateless: everything lives in useOrdersListState. */
export const OrdersFilterBar = forwardRef<HTMLInputElement, OrdersFilterBarProps>(
  function OrdersFilterBar({ state, stats, canSeeTrash, canCreate = false, onExport, exporting = false, summary }, searchRef) {
    const phone = useMediaQuery("(max-width: 639px)");
    const [moreOpen, setMoreOpen] = useState(false);
    // Scan a parcel label / tracking code / order QR with the phone to find its order.
    const [scanning, setScanning] = useState(false);
    const [scanFeedback, setScanFeedback] = useState<CameraFeedback | null>(null);
    // A label, tracking code, order number or QR that names one order opens it; anything else (a phone, a SKU) becomes
    // the search. Same resolver as the dispatch scanner, so every code it knows works here too.
    const onScanned = async (code: string) => {
      setScanFeedback({ tone: "busy", text: `Looking up ${code}…` });
      try {
        const r = await resolveCode(code, "DISPATCH");
        if (r.kind === "ORDER" && r.orderId) {
          setScanning(false);
          state.openOrder(r.orderId);
          return;
        }
      } catch {
        // no scanner permission or offline: search for the code instead
      }
      setScanning(false);
      state.setSearch(code);
    };
    const barRef = useStickyToolbarHeight<HTMLDivElement>();
    const [viewsOpen, setViewsOpen] = useState(false);
    const viewsRef = useRef<HTMLButtonElement>(null);
    // Saved views (DR-18): a named Orders URL. `view` (active/trash) is part of what a view saves here.
    const searchParams = useSearchParams();
    const saved = useSavedViews("orders");
    const currentQuery = currentViewQuery(searchParams.toString(), { keepView: true });
    const matchingSaved = saved.views.find((v) => currentViewQuery(v.query, { keepView: true }) === currentQuery);
    const moreRef = useRef<HTMLButtonElement>(null);
    const { more } = state;
    // Scheduled orders are counted on their own pill (not in Pending / Confirmed), so All adds them back.
    const scheduledCount = stats?.queueCounts?.onHold;
    const statusTotal = stats ? Object.values(stats.statusCounts).reduce((sum, n) => sum + n, 0) + (scheduledCount ?? 0) : undefined;
    const scheduledOn = state.queue === "onHold";
    const active = state.view === "active";
    // Views on show: the selected one plus every queue where a person has work waiting. Empty or slice-only queues
    // (COD, cancelled/returned) sit under "More views", so the row stays a short to-do list instead of nine pills.
    const queueCount = (id: OrderQueueId) => stats?.queueCounts?.[id];
    // Scheduled is a step in the status row (after Pending), not a view.
    const viewQueues = ORDER_QUEUE_IDS.filter((id) => id !== "onHold");
    const shownQueues = viewQueues.filter((id) => state.queue === id || (QUEUE_NEEDS_PERSON.has(id) && (queueCount(id) ?? 0) > 0));
    const moreQueues = viewQueues.filter((id) => !shownQueues.includes(id));
    const returnsPending = stats?.returnRequestsPending ?? 0;
    // On the active list the status pills and the views row already show (pressed) what these chips would say.
    const chips = active ? state.chips.filter((c) => !c.key.startsWith("f.status:") && !c.key.startsWith("f.queue:")) : state.chips;

    // Status: multi-select toggles (one status → `status`, several → `statusIn`). A divider separates in-flight statuses
    // from outcomes.
    const allPill = (
      <button
        type="button"
        aria-pressed={state.statuses.length === 0 && !state.queue}
        onClick={state.clearStatuses}
        className={cn(tabBase, state.statuses.length === 0 && !state.queue ? tabOn : tabOff)}
      >
        All <CountBadge value={statusTotal} />
      </button>
    );
    const statusPills = (
      <>
        {ORDER_STATUSES.map((s) => {
          const on = state.statuses.includes(s);
          return (
            <span key={s} className="flex shrink-0 items-center gap-1.5">
              {s === FIRST_OUTCOME_STATUS && <span className="mx-1 h-4 w-px bg-line" aria-hidden="true" />}
              <button
                type="button"
                aria-pressed={on}
                onClick={() => state.toggleStatus(s)}
                className={cn(tabBase, on ? tabOn : tabOff)}
              >
                {orderStatusShortLabel(s)}
                <CountBadge value={stats?.statusCounts[s]} />
              </button>
              {/* Scheduled (owner 2026-12-02): orders the customer wants on a later day, a step of their own. */}
              {s === "PENDING" && (
                <button
                  type="button"
                  aria-pressed={scheduledOn}
                  onClick={() => state.selectQueue("onHold")}
                  data-testid="orders-scheduled-pill"
                  className={cn(tabBase, scheduledOn ? tabOn : tabOff)}
                >
                  <CalendarClock size={14} aria-hidden="true" className={scheduledOn ? "text-fg" : "text-fg-subtle"} />
                  Scheduled
                  <CountBadge value={scheduledCount} />
                </button>
              )}
            </span>
          );
        })}
      </>
    );
    const viewPills = (
      <>
        <span className="mr-1 shrink-0 text-sm font-medium text-fg-muted max-sm:hidden">Views</span>
        {/* Which queues have work is only known once the counts load — hold the row's place until then. */}
        {!stats && <span className="ui-skeleton h-8 w-32 shrink-0 rounded-full" aria-hidden="true" />}
        {shownQueues.map((id) => {
          const on = state.queue === id;
          const count = queueCount(id);
          return (
            <button key={id} type="button" aria-pressed={on} onClick={() => state.selectQueue(id)} className={cn(viewBase, on ? viewOn : viewOff)}>
              {!on && QUEUE_NEEDS_PERSON.has(id) && (count ?? 0) > 0 && <span className="h-1.5 w-1.5 rounded-full bg-warning-solid" aria-hidden="true" />}
              {ORDER_QUEUE_LABELS[id]}
              <CountBadge value={count} inverted={on} />
            </button>
          );
        })}
        {returnsPending > 0 && (
          <Link href="/admin/return-requests" className={cn(viewBase, viewOff)}>
            <span className="h-1.5 w-1.5 rounded-full bg-warning-solid" aria-hidden="true" />
            Returns to review
            <CountBadge value={returnsPending} />
          </Link>
        )}
        {stats && (moreQueues.length > 0 || returnsPending === 0) && (
          <>
            <button
              ref={viewsRef}
              type="button"
              onClick={() => setViewsOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={viewsOpen}
              className={cn(viewBase, viewOff, "text-fg-muted")}
            >
              More views <ChevronDown size={13} aria-hidden="true" />
            </button>
            <Popover open={viewsOpen} onClose={() => setViewsOpen(false)} anchorRef={viewsRef} align="start" role="menu" aria-label="More views" className="w-64 p-1.5">
              {moreQueues.map((id) => (
                <button
                  key={id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setViewsOpen(false);
                    state.selectQueue(id);
                  }}
                  className="ui-menu-item justify-between"
                >
                  {ORDER_QUEUE_LABELS[id]}
                  <span className="tabular-nums opacity-70">{formatCount(queueCount(id) ?? 0)}</span>
                </button>
              ))}
              {returnsPending === 0 && (
                <Link href="/admin/return-requests" role="menuitem" className="ui-menu-item justify-between">
                  Returns to review
                  <span className="tabular-nums opacity-70">0</span>
                </Link>
              )}
            </Popover>
          </>
        )}
        {saved.views.map((v) => {
          const on = matchingSaved?.id === v.id;
          return (
            <span key={v.id} className="flex shrink-0 items-center">
              <button
                type="button"
                aria-pressed={on}
                title={v.shared && !v.mine && v.createdBy ? `Shared by ${v.createdBy}` : undefined}
                onClick={() => applyQuery(on ? "" : v.query)}
                className={cn(viewBase, on ? viewOn : viewOff)}
              >
                {v.shared && <Users size={12} aria-label="Shared" />}
                {v.label}
              </button>
              {v.mine && (
                <button
                  type="button"
                  onClick={() => saved.remove(v.id)}
                  aria-label={`Delete view ${v.label}`}
                  className="ml-0.5 rounded-full p-1 text-fg-subtle transition-colors duration-fast hover:bg-accent/[0.06] hover:text-fg"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              )}
            </span>
          );
        })}
        {currentQuery && !matchingSaved && (
          <SaveViewButton saving={saved.saving} onSave={(label, shared) => saved.save(label, currentQuery, shared)} />
        )}
      </>
    );

    return (
      // Opaque (not glass): it floats over scrolling rows, and translucency let row text bleed through its edge.
      // Sticky from sm up (on a phone the pill rows would pin ~40% of the screen, so there it scrolls away). Its measured
      // height places the table's sticky column titles right under it (use-sticky-toolbar.ts).
      <div ref={barRef} data-pinned-top="" className="z-sticky -mx-4 space-y-2.5 border-b border-line bg-canvas px-4 pb-3 pt-1 sm:sticky sm:space-y-2 sm:pb-2.5 sm:pt-1 sm:top-chrome sm:-mx-page sm:px-page">
        <div className="flex flex-nowrap items-center gap-2 sm:flex-wrap sm:gap-2.5" data-testid="orders-toolbar">
          {/* From xl the page's actions share this row (the page header is hidden there), so the list starts a row higher
              and Create order stays in reach while scrolling. The top bar already shows "Orders"; this title is for
              screen readers. */}
          <h1 className="hidden xl:sr-only xl:block">Orders</h1>
          {canSeeTrash && (
            <div className="hidden sm:block">
            <SegmentedControl
              aria-label="Orders view"
              value={state.view}
              onChange={state.setView}
              options={[
                { value: "active", label: "Active" },
                { value: "trash", label: "Trash", testId: "orders-view-trash" },
              ]}
            />
            </div>
          )}
          <SearchInput
            ref={searchRef}
            wrapperClassName="min-w-0 flex-1 sm:w-52 sm:flex-none lg:w-72 xl:w-auto xl:min-w-48 xl:max-w-72 xl:flex-1"
            placeholder="Order, phone or tracking code"
            aria-label="Search orders"
            value={state.search}
            onChange={state.setSearch}
            emptyAdornment={
              <kbd className="hidden rounded border border-line px-1.5 font-sans text-xs font-medium text-fg-subtle sm:inline-block">/</kbd>
            }
          />
          <Button variant="outline" size="sm" onClick={() => { setScanFeedback(null); setScanning(true); }} aria-label="Scan a label to find its order" title="Scan a label to find its order" className="px-2.5">
            <Camera size={15} aria-hidden="true" />
          </Button>
          {scanning && (
            <CameraScanner
              title="Find an order"
              feedback={scanFeedback}
              onCode={(code) => void onScanned(code)}
              onClose={() => setScanning(false)}
            />
          )}
          <Button
            ref={moreRef}
            variant="outline"
            size="sm"
            onClick={() => setMoreOpen((v) => !v)}
            aria-expanded={moreOpen}
            aria-haspopup="dialog"
            className="max-sm:px-2.5"
          >
            <SlidersHorizontal size={14} /> <span className="max-sm:sr-only">Filters</span>
            {more.count > 0 && <span className="rounded-full bg-accent px-1.5 text-xs font-semibold text-accent-fg">{more.count}</span>}
            {!active && <span className="text-xs font-semibold text-accent sm:hidden">Trash</span>}
          </Button>
          {/* Phones: the page title is in the top bar, so Create order sits here, still one tap away. */}
          {canCreate && (
            <Link href="/admin/orders/new" aria-label="Create order" className={cn(buttonVariants({ size: "sm" }), "shrink-0 px-2.5 md:hidden")}>
              <Plus size={16} aria-hidden="true" />
            </Link>
          )}
          <div className="ml-auto hidden items-center gap-2 sm:flex">
            <div>
              <OrdersDisplayMenu state={state} />
            </div>
            <PageSizeSelect value={state.pageSize} onChange={state.setPageSize} />
            {onExport && (
              <Button variant="outline" size="sm" loading={exporting} onClick={onExport} aria-label="Export CSV" title="Export the current filtered list as CSV" className="hidden px-2.5 xl:inline-flex">
                {!exporting && <Download size={15} aria-hidden="true" />}
              </Button>
            )}
            {canCreate && (
              <Link href="/admin/orders/new" className={cn(buttonVariants({ size: "sm" }), "hidden shrink-0 xl:inline-flex")}>
                <Plus size={15} aria-hidden="true" /> Create order
              </Link>
            )}
          </div>

          <Popover open={moreOpen} onClose={() => setMoreOpen(false)} anchorRef={moreRef} align="start" aria-label="More filters" sheetOnPhone className="w-[min(92vw,640px)] p-4">
            {/* Phones: the toolbar's Active/Trash switch and page size live here, out of the list's first screen. */}
            <div className="mb-4 flex items-center justify-between gap-3 border-b border-line-subtle pb-4 sm:hidden">
              {canSeeTrash ? (
                <SegmentedControl
                  aria-label="Orders view"
                  value={state.view}
                  onChange={state.setView}
                  options={[
                    { value: "active", label: "Active" },
                    { value: "trash", label: "Trash" },
                  ]}
                />
              ) : (
                <span />
              )}
              <PageSizeSelect value={state.pageSize} onChange={state.setPageSize} />
            </div>
            {onExport && (
              <Button variant="outline" size="sm" loading={exporting} onClick={onExport} className="mb-4 w-full md:hidden">
                {!exporting && <Download size={14} />} Export this list (CSV)
              </Button>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Payment status" htmlFor="f-payment-status">
                <Select id="f-payment-status" value={more.paymentStatus} onChange={(e) => more.setPaymentStatus(e.target.value as PaymentStatus | "")}>
                  <option value="">Any</option>
                  {paymentStatusEnum.options.map((s) => (
                    <option key={s} value={s}>
                      {paymentStatusLabel(s)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Payment method" htmlFor="f-payment-method">
                <Select id="f-payment-method" value={more.paymentMethod} onChange={(e) => more.setPaymentMethod(e.target.value as PaymentMethod | "")}>
                  <option value="">Any</option>
                  {paymentMethodEnum.options.map((m) => (
                    <option key={m} value={m}>
                      {paymentMethodLabel(m)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Courier" htmlFor="f-courier-booked">
                <Select id="f-courier-booked" value={more.courierBooked} onChange={(e) => more.setCourierBooked(e.target.value as "" | "true" | "false")}>
                  <option value="">Any</option>
                  <option value="false">Not booked</option>
                  <option value="true">Booked</option>
                </Select>
              </Field>
              <Field label="Delivery status" htmlFor="f-courier-status">
                <Select id="f-courier-status" value={more.courierStatus} onChange={(e) => more.setCourierStatus(e.target.value)}>
                  <option value="">Any</option>
                  {COURIER_DELIVERY_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {courierStatusLabel(s)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Division" htmlFor="f-division">
                <Select id="f-division" value={more.division} onChange={(e) => more.setDivision(e.target.value as BdDivision | "")}>
                  <option value="">Any</option>
                  {BD_DIVISIONS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="District" htmlFor="f-district">
                <SearchableSelect
                  id="f-district"
                  value={more.district}
                  onChange={more.setDistrict}
                  options={more.division ? BD_DISTRICTS_BY_DIVISION[more.division] : ALL_BD_DISTRICTS}
                  placeholder="Any district"
                />
              </Field>
              {/* One tap for the ranges asked about every day; the two dates below stay for any other range. */}
              <div className="sm:col-span-2">
                <p className="ui-label">Placed</p>
                <div role="group" aria-label="Placed — quick ranges" className="flex flex-wrap gap-1.5" data-testid="orders-date-presets">
                  {DATE_PRESETS.map((p) => {
                    const today = todayLocal();
                    const on = activeDatePreset({ from: more.dateFrom, to: more.dateTo }, today) === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => {
                          if (on) return more.setDateRange("", "");
                          const r = datePresetRange(p.id, today);
                          more.setDateRange(r.from, r.to);
                        }}
                        className={cn(tabBase, on ? tabOn : tabOff)}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <Field label="Placed from" htmlFor="f-date-from">
                <Input id="f-date-from" type="date" value={more.dateFrom} onChange={(e) => more.setDateFrom(e.target.value)} />
              </Field>
              <Field label="Placed to" htmlFor="f-date-to">
                <Input id="f-date-to" type="date" value={more.dateTo} onChange={(e) => more.setDateTo(e.target.value)} />
              </Field>
            </div>
            {more.count > 0 && (
              <div className="mt-3 flex justify-end border-t border-line-subtle pt-3">
                <Button variant="outline" size="sm" onClick={more.clear}>
                  <X size={14} /> Clear these filters
                </Button>
              </div>
            )}
          </Popover>
        </div>

        {active && (
          <>
            {/* Statuses in their own row on every screen, a phone included (owner, 2026-12-27): sharing one row with the
                work queues pushed Pending and Confirmed a screen and a half to the right, out of sight. */}
            <HScrollShadow className="overflow-x-auto">
              <div
                role="group"
                aria-label="Filter by status (select several)"
                className="flex flex-nowrap items-center gap-1.5 py-0.5"
                data-testid={phone ? "orders-phone-pills" : undefined}
              >
                {allPill}
                {statusPills}
              </div>
            </HScrollShadow>
            <div className="flex items-center gap-4">
              <HScrollShadow className="overflow-x-auto" wrapperClassName="min-w-0 flex-1">
                <div role="group" aria-label="Quick filters" className="flex flex-nowrap items-center gap-1.5 py-0.5">{viewPills}</div>
              </HScrollShadow>
              {summary && <p className="hidden shrink-0 text-sm tabular-nums text-fg-muted xl:block">{summary}</p>}
            </div>
          </>
        )}

        {chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5" aria-label="Active filters">
            {chips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.onRemove}
                aria-label={`Remove filter ${chip.label}`}
                className="flex min-h-[28px] items-center gap-1 rounded-full bg-surface-hover py-1 pl-2.5 pr-1.5 text-xs font-medium text-fg transition-colors duration-fast ease-smooth hover:bg-line"
              >
                {chip.label}
                <X size={12} className="text-fg-subtle" aria-hidden="true" />
              </button>
            ))}
            <button type="button" onClick={state.clearAll} className="px-1 text-xs font-medium text-fg-muted underline-offset-2 hover:text-fg hover:underline">
              Clear all
            </button>
          </div>
        )}
      </div>
    );
  },
);
