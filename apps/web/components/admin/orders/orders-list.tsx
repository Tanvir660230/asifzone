"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  ExternalLink,
  Eye,
  FileText,
  MoreHorizontal,
  Package,
  PackageCheck,
  Phone,
  Printer,
  RefreshCw,
  Unlink,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Truck,
} from "lucide-react";
import { allowedNextOrderStatuses, courierBookingBlocker, type AdminOrderListItem, type ListDensity, type OrderListItemSummary } from "@clothing-brand/shared";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Popover } from "@/components/ui/popover";
import { DropdownMenu, type DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Table, TableCell, TableContainer, TableHead, TableHeaderCell, TableMessageRow, TableRow, TableSkeleton } from "@/components/ui/table";
import { OrderStatusIcon } from "@/components/admin/order-status-icon";
import { formatCount, formatPrice, formatStoreDate, formatStoreTime, orderStatusBadgeClass, orderStatusLabel, orderStatusShortLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import { OwnFieldLines } from "@/components/admin/own-fields/own-field-lines";
import { OwnTagChips } from "@/components/admin/own-tags/own-tag-chips";
import { CourierTrustBadge } from "./courier-record";
import { CourierCell, HoldChip, OrderRiskBadge, OrderStatusBadge, PaymentBadges } from "./order-badges";
import { OrderSourceMark } from "./order-source";
import { useOrderRisk } from "./use-order-risk";
import type { OrderRisk } from "@/lib/api/admin-analytics";
import { COURIER_PROVIDER_LABEL, nextStatusesFor, orderAttention, prefetchOrder, type OrderPermissions } from "./order-domain";
import { canMarkPacked, type OrderCommands } from "./use-order-commands";
import type { OrderOptionalColumn, SortColumn } from "./use-orders-list-state";
import { Thumbnail } from "@/components/admin/thumbnail";
import { useShortcut } from "@/hooks/use-shortcut";
import { CallLink } from "@/components/admin/softphone/call-link";
import { UiText } from "@/components/ui/ui-text";

export interface OrdersListProps {
  items: AdminOrderListItem[];
  total: number | undefined;
  isLoading: boolean;
  /** A refetch (poll, filter change) is in flight — announced as aria-busy on the list. */
  isFetching?: boolean;
  selected: Set<string>;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
  sortBy: SortColumn | undefined;
  sortDir: "asc" | "desc";
  onSort: (column: SortColumn) => void;
  onOpen: (id: string) => void;
  /** The order open beside the list (tablet), marked in it. */
  openId?: string | null;
  commands: OrderCommands;
  perms: OrderPermissions;
  empty: ReactNode;
  /** Row height (plan M10) — the table's cell padding; the phone cards keep one size. */
  density?: ListDensity;
  /** Optional columns this admin has hidden. */
  hiddenColumns?: ReadonlySet<OrderOptionalColumn>;
  /** Order history: no selection, no status moves, no booking — open, print and invoice only. Corrections happen on the
   * order itself, through the workflows that keep their own trail (refunds, returns, payments). */
  readOnly?: boolean;
}

/** Cell padding per density: compact fits about twice the rows of comfortable on one screen. */
const DENSITY_PAD: Record<ListDensity, string> = {
  compact: "px-3 py-1",
  standard: "px-3 py-1.5",
  comfortable: "px-3 py-3.5",
};
/** The order-source logo's fixed slot before the order number, sized to the row: a compact row stays one text line tall. */
const SOURCE_SLOT: Record<ListDensity, { size: number; slot: string; gap: string; headerIndent: string }> = {
  compact: { size: 20, slot: "w-5", gap: "gap-2", headerIndent: "w-5 mr-2" },
  standard: { size: 28, slot: "w-7", gap: "gap-3", headerIndent: "w-7 mr-3" },
  comfortable: { size: 28, slot: "w-7", gap: "gap-3", headerIndent: "w-7 mr-3" },
};
/** Every column the table can draw: checkbox, order, product, customer, payment, total, status, courier, placed, actions. */
const ALL_COLUMNS = 10;

function SortableHeader({
  column,
  label,
  props,
  align,
  className,
  lead,
}: {
  column: SortColumn;
  label: string;
  props: OrdersListProps;
  align?: "right";
  className?: string;
  /** Width classes of an empty slot before the label, so it starts where the cells' text does (the Order column's
   * source logo). */
  lead?: string;
}) {
  const active = props.sortBy === column;
  const Icon = active ? (props.sortDir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <TableHeaderCell
      align={align}
      className={cn("px-3 py-2.5", className)}
      aria-sort={active ? (props.sortDir === "asc" ? "ascending" : "descending") : "none"}
    >
      {lead && <span className={cn("inline-block align-middle", lead)} aria-hidden="true" />}
      <button
        type="button"
        onClick={() => props.onSort(column)}
        className={cn(
          "inline-flex items-center gap-1 whitespace-nowrap font-semibold transition-colors",
          active ? "text-fg" : "text-fg-muted hover:text-fg",
        )}
      >
        <UiText>{label}</UiText>
        <Icon size={12} className={active ? "text-fg" : "text-fg-subtle"} aria-hidden="true" />
      </button>
    </TableHeaderCell>
  );
}

/** First line item at a glance; links to the live storefront product (opens a new tab). */
function ProductCell({ summary, compact = false }: { summary: OrderListItemSummary; compact?: boolean }) {
  if (!summary.firstItem) return <span className="text-xs text-fg-subtle">—</span>;
  const { name, size, color, imageUrl, productSlug } = summary.firstItem;
  const extra = summary.totalItems - 1;
  // Size and colour lead: a page of one product (every row "Haven Sleeveless Jacket – …") differs only there.
  const variant = [size, color].filter(Boolean).join(" · ");
  const more = extra > 0 ? `+${extra} more item${extra > 1 ? "s" : ""}` : "";
  const lead = compact ? [variant, name].filter(Boolean).join(" · ") : variant || name;
  const subtitle = compact ? "" : [variant ? name : "", more].filter(Boolean).join(" · ");
  const content = (
    <>
      <span
        className={cn("flex shrink-0 items-center justify-center overflow-hidden rounded-md border border-line-subtle bg-surface-muted", compact ? "h-6 w-6" : "h-9 w-9")}
      >
        {imageUrl ? (
          <Thumbnail src={imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <Package size={14} className="text-line-strong" aria-hidden="true" />
        )}
      </span>
      <span className="min-w-0">
        <span className={cn("block max-w-[170px] truncate text-fg group-hover/product:text-info-fg group-hover/product:underline", variant && "font-medium")}>{lead}</span>
        {subtitle && <span className="block max-w-[170px] truncate text-xs text-fg-muted">{subtitle}</span>}
      </span>
    </>
  );
  if (!productSlug) {
    return (
      <span className="flex items-center gap-2.5 opacity-75" title={`${name} — product no longer available`}>
        {content}
      </span>
    );
  }
  return (
    <Link prefetch={false} href={`/product/${productSlug}`} target="_blank" className="group/product flex items-center gap-2.5" title={`View ${name} on the store (new tab)`}>
      {content}
    </Link>
  );
}

/** The card's line of goods: the first item's photo and name, its variant, and how many more there are. Plain text — the
 * whole card opens the order, so it can't hold the table's link to the storefront. */
function CardItems({ summary }: { summary: OrderListItemSummary }) {
  if (!summary.firstItem) return null;
  const { name, size, color, imageUrl } = summary.firstItem;
  const extra = summary.totalItems - 1;
  const variant = [size, color].filter(Boolean).join(" · ");
  return (
    <span className="flex items-center gap-2.5">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md border border-line-subtle bg-surface-muted">
        {imageUrl ? (
          <Thumbnail src={imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <Package size={13} className="text-line-strong" aria-hidden="true" />
        )}
      </span>
      <span className="min-w-0 truncate text-sm text-fg">
        {variant && <span className="font-semibold text-fg">{variant} · </span>}
        {name}
        {extra > 0 && <span className="text-fg-subtle"> · +{extra} more</span>}
      </span>
    </span>
  );
}

/** The status pill doubles as the status control: it lists only the moves the shared state machine allows from here. */
function StatusPicker({ order, commands, canManage, canCancel, card = false }: { order: AdminOrderListItem; commands: OrderCommands; canManage: boolean; canCancel: boolean; /** On a phone card the word and colour are enough: without its icon the whole row fits one line at 375px. */ card?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const next = nextStatusesFor(order.status, { cancel: canCancel });
  if (order.deletedAt || !canManage || next.length === 0) return <OrderStatusBadge status={order.status} short className="h-8" />;
  return (
    <>
      <button
        ref={ref}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Status ${orderStatusLabel(order.status)} — change status of ${order.orderNumber}`}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-medium transition-opacity duration-fast hover:opacity-85",
          orderStatusBadgeClass(order.status),
          card && "max-sm:gap-1 max-sm:px-2",
        )}
      >
        <OrderStatusIcon status={order.status} size={12} className={cn("shrink-0", card && "max-sm:hidden")} />
        <UiText>{orderStatusShortLabel(order.status)}</UiText>
        <ChevronDown size={11} className="opacity-60" aria-hidden="true" />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={ref} align="start" role="menu" aria-label={`Move ${order.orderNumber} to`} className="w-60 p-1.5">
        <p className="px-2.5 pb-1 pt-1 text-xs font-medium text-fg-muted" aria-hidden="true">
          Move to
        </p>
        {next.map((s) => (
          <button
            key={s}
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              commands.requestStatusChange([order], s);
            }}
            className="ui-menu-item"
          >
            <OrderStatusIcon status={s} size={14} className="shrink-0" />
            <UiText>{orderStatusLabel(s)}</UiText>
          </button>
        ))}
      </Popover>
    </>
  );
}

function rowActions(
  order: AdminOrderListItem,
  { commands, perms, onOpen, navigate, readOnly }: Pick<OrdersListProps, "commands" | "perms" | "onOpen" | "readOnly"> & { navigate: (href: string) => void },
): DropdownMenuItem[] {
  const view: DropdownMenuItem = { label: "Quick view", icon: Eye, onClick: () => onOpen(order.id) };
  const page: DropdownMenuItem = { label: "Open full page", icon: ExternalLink, onClick: () => navigate(`/admin/orders/${order.id}`) };
  if (order.deletedAt) {
    return [
      view,
      ...(perms.trash
        ? [
            { label: "Restore", icon: RotateCcw, onClick: () => commands.restore(order) },
            { label: "Delete permanently", icon: Trash2, destructive: true, onClick: () => commands.purge(order) },
          ]
        : []),
    ];
  }
  const items: DropdownMenuItem[] = [view, page];
  items.push({ label: "Print label", icon: Printer, onClick: () => commands.printLabels([order.id]) });
  items.push({ label: "Invoice", icon: FileText, onClick: () => window.open(`/admin/orders/${order.id}/invoice`, "_blank", "noopener") });
  if (readOnly) return items;
  if (perms.courier) {
    if (!courierBookingBlocker(order)) items.push({ label: `Book with ${COURIER_PROVIDER_LABEL}`, icon: Truck, onClick: () => commands.bookCourier(order) });
    else if (order.courierConsignmentId && !order.courierExternal) items.push({ label: "Sync courier status", icon: RefreshCw, onClick: () => commands.syncCourier(order) });
    if (order.courierConsignmentId) {
      items.push(
        order.courierExternal
          ? { label: "Check on our courier account", icon: RefreshCw, onClick: () => commands.setCourierExternal([order], false) }
          : { label: "Booked on another account", icon: Unlink, onClick: () => commands.setCourierExternal([order], true) },
      );
    }
  } else if (perms.courierNotConnected && !courierBookingBlocker(order)) {
    items.push({ label: `Book with ${COURIER_PROVIDER_LABEL}`, icon: Truck, onClick: commands.explainCourierNotConnected });
  }
  if (perms.manage && perms.courierConfigured && !order.deliveryScore) {
    items.push({ label: "Check delivery score", icon: ShieldCheck, onClick: () => commands.checkDeliveryScore([order], true) });
  }
  if (perms.trash) items.push({ label: "Move to Trash", icon: Trash2, destructive: true, onClick: () => commands.trash(order) });
  return items;
}

function RowActionsMenu({ order, ...ctx }: { order: AdminOrderListItem } & Pick<OrdersListProps, "commands" | "perms" | "onOpen" | "readOnly">) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  return (
    <>
      <IconButton ref={ref} onClick={() => setOpen((v) => !v)} aria-label={`Actions for ${order.orderNumber}`} aria-haspopup="menu" aria-expanded={open}>
        <MoreHorizontal size={16} />
      </IconButton>
      <DropdownMenu
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={ref}
        items={rowActions(order, { ...ctx, navigate: router.push })}
        align="end"
        label={`Actions for ${order.orderNumber}`}
      />
    </>
  );
}

/** Whether the order changed status after it was placed. The same transaction as the order itself (a phone order
 * confirmed on creation) is no separate move. */
function hasMoved(order: AdminOrderListItem): boolean {
  const moved = order.statusChangedAt;
  return Boolean(moved) && new Date(moved!).getTime() - new Date(order.createdAt).getTime() >= 1_000;
}

/** "Packed 29 Oct · 4:10 pm" — when the order moved to its current status, if that was after it was placed. */
function MovedLine({ order }: { order: AdminOrderListItem }) {
  const moved = order.statusChangedAt;
  if (!moved || !hasMoved(order)) return null;
  return (
    <span className="mt-0.5 block text-xs text-fg-subtle" data-testid="order-moved" title={`Placed ${formatStoreDate(order.createdAt)} · ${formatStoreTime(order.createdAt)}`}>
      {orderStatusShortLabel(order.status)} {formatStoreDate(moved)} · {formatStoreTime(moved)}
    </span>
  );
}

/** "25 Dec" — the year only when it isn't this one, so number, time and COD share one line on a phone. */
function cardDate(iso: string): string {
  const text = formatStoreDate(iso);
  const year = ` ${formatStoreDate(new Date()).split(" ").pop()}`;
  return text.endsWith(year) ? text.slice(0, -year.length) : text;
}

/** What about the order needs attention, in words (the first item, "+n" for more; the full list is in the detail view).
 * A tooltip-only icon said nothing on a phone and, on every row, nothing at all. `hideSyncError`: the list's banner
 * already covers a sync failure shared by many orders. */
function AttentionMarker({ order, hideSyncError = false, short = false }: { order: AdminOrderListItem; hideSyncError?: boolean; /** On a card: the word alone, the order it repeats is in the detail. */ short?: boolean }) {
  const items = orderAttention(order).filter((i) => i.tone !== "info" && !(hideSyncError && i.key === "courier-sync"));
  if (items.length === 0) return null;
  const urgent = items.some((i) => i.tone === "danger");
  const first = items.find((i) => i.tone === "danger") ?? items[0]!;
  const text = items.map((i) => i.label).join(" · ");
  return (
    <span
      className={cn(
        "inline-flex min-w-0 max-w-[210px] items-center gap-1 rounded-md px-1.5 py-px text-xs font-medium",
        urgent ? "bg-danger-100 text-danger-fg" : "bg-warning-100 text-warning-fg",
      )}
      title={text}
      data-testid="order-attention"
    >
      <AlertCircle size={11} className="shrink-0" aria-hidden="true" />
      <span className="sr-only"><UiText>Needs attention:</UiText> <UiText>{text}</UiText></span>
      <span className="truncate" aria-hidden="true"><UiText>{short && first.key === "possible-duplicate" ? "Duplicate?" : first.label}</UiText></span>
      {items.length > 1 && <span className="shrink-0" aria-hidden="true">+{items.length - 1}</span>}
    </span>
  );
}

/** One courier sync error shared by 3+ orders on the page is a key or connection problem, not 3 parcel problems: the
 * list says it once (above the rows) and the rows stop repeating it. */
/** The courier refused this key for these parcels (401/403): wrong key, or parcels booked on someone else's account. Only
 * then is "another account" a sensible answer — not for timeouts, outages or a blocked request. */
function notAllowedToRead(message: string): boolean {
  return /HTTP 40[13]\b/.test(message);
}

function sharedCourierSyncError(items: AdminOrderListItem[]): { message: string; count: number } | null {
  const counts = new Map<string, number>();
  for (const o of items) if (o.courierSyncError) counts.set(o.courierSyncError, (counts.get(o.courierSyncError) ?? 0) + 1);
  let top: { message: string; count: number } | null = null;
  for (const [message, count] of counts) if (count >= 3 && (!top || count > top.count)) top = { message, count };
  return top;
}

function CustomerCell({ order, commands, perms, risk }: { order: AdminOrderListItem; risk?: OrderRisk } & Pick<OrdersListProps, "commands" | "perms">) {
  return (
    <span className="flex items-center">
      <span className="min-w-0">
        <span className="block max-w-[180px] truncate text-fg" title={order.customerName}>
          {order.customerName}
        </span>
        {/* Never wrapped, and tap-to-call: a COD order is confirmed by phoning this number. */}
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-fg-subtle">
          <CallLink
            phone={order.customerPhone}
            name={order.customerName}
            orderId={order.id}
            className="tap-target inline-flex min-h-6 items-center whitespace-nowrap tabular-nums underline-offset-2 hover:text-fg hover:underline"
            aria-label={`Call ${order.customerName} on ${order.customerPhone}`}
          >
            {order.customerPhone}
          </CallLink>
          <CourierTrustBadge
            score={order.deliveryScore}
            history={risk?.history}
            onCheck={perms.manage && perms.courierConfigured ? () => commands.checkDeliveryScore([order], true) : undefined}
            checking={commands.pending.scoreOrderId === order.id}
          />
          <OrderRiskBadge risk={risk} />
        </span>
      </span>
    </span>
  );
}

/** A finished order's courier chip under the status pill only repeats it ("Delivered" twice) — leave it to the courier
 * column and the order page. A sync problem still shows. */
function courierEchoesStatus(order: AdminOrderListItem): boolean {
  if (order.courierSyncError) return false;
  return ["DELIVERED", "PARTIALLY_DELIVERED", "CANCELLED", "RETURNED"].includes(order.status);
}

/** Which layout the screen shows: the table from xl (1280px), cards below. Null until the browser has said (the first
 * render, before any rows exist), when both are drawn and CSS hides one — after that only the one on screen is built, so
 * a phone isn't also laying out a hidden 10-column table for every order (and the other way round on a desktop). */
function useOrdersLayout(): "table" | "cards" | null {
  const [layout, setLayout] = useState<"table" | "cards" | null>(null);
  useEffect(() => {
    const mql = window.matchMedia("(min-width: 1280px)");
    const update = () => setLayout(mql.matches ? "table" : "cards");
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);
  return layout;
}

/**
 * The list behind a memo wall. The Orders page re-renders for reasons no row cares about — scrolling past the "hold the
 * rows" line, the stats poll, the "N new" count — and each of those used to rebuild every row: with 200 orders on a
 * phone that froze the scroll for a moment each time (measured 2026-12-20). The page's callbacks and command functions
 * are new on every render, so they are reached through one ref and handed down under names that never change; the list
 * itself re-renders only when what it shows changes (the orders, the selection, a pending action, permissions).
 */
export function OrdersList(props: OrdersListProps) {
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });
  const handlers = useMemo(
    () => ({
      onToggle: (id: string) => latest.current.onToggle(id),
      onToggleAll: () => latest.current.onToggleAll(),
      onSort: (column: SortColumn) => latest.current.onSort(column),
      onOpen: (id: string) => latest.current.onOpen(id),
    }),
    [],
  );
  const pendingKey = JSON.stringify(props.commands.pending);
  const commands = useMemo(() => {
    const now = latest.current.commands;
    const forward = Object.fromEntries(
      Object.entries(now)
        .filter(([, value]) => typeof value === "function")
        .map(([name]) => [name, (...args: unknown[]) => (latest.current.commands as unknown as Record<string, (...a: unknown[]) => unknown>)[name]!(...args)]),
    );
    return { ...now, ...forward, pending: JSON.parse(pendingKey) } as OrderCommands;
  }, [pendingKey]);
  const permsKey = JSON.stringify(props.perms);
  const perms = useMemo(() => JSON.parse(permsKey) as OrderPermissions, [permsKey]);
  // The empty state is built fresh by the page each render; it only matters while there is nothing to list.
  const empty = props.items.length === 0 ? props.empty : null;
  return <OrdersListView {...props} {...handlers} commands={commands} perms={perms} empty={empty} />;
}

/** ≥xl: the data table. Below xl: cards — a compressed table on a touch tablet reads worse than fewer, larger cards. */
const OrdersListView = memo(function OrdersListView(props: OrdersListProps) {
  const { items, isLoading, selected, onToggle, onToggleAll, onOpen, commands, empty, density = "standard", hiddenColumns, readOnly = false, openId } = props;
  // Read-only (Order history): nothing that changes an order is offered — no status picker, booking or confirm.
  const perms = readOnly ? { ...props.perms, manage: false, cancel: false, courier: false, courierNotConnected: false, trash: false } : props.perms;
  const pad = DENSITY_PAD[density];
  const layout = useOrdersLayout();
  const sourceSlot = SOURCE_SLOT[density];
  const shows = (column: OrderOptionalColumn) => !hiddenColumns?.has(column);
  const columnCount = ALL_COLUMNS - (hiddenColumns?.size ?? 0) - (readOnly ? 1 : 0);
  // A row the pointer rests on (120 ms — not one it sweeps across) or that takes keyboard focus has its detail fetched,
  // so Quick view opens already filled in.
  const queryClient = useQueryClient();
  const hoverTimer = useRef<number | undefined>(undefined);
  const warm = (id: string) => ({
    onMouseEnter: () => {
      window.clearTimeout(hoverTimer.current);
      hoverTimer.current = window.setTimeout(() => prefetchOrder(queryClient, id), 120);
    },
    onMouseLeave: () => window.clearTimeout(hoverTimer.current),
    onFocus: () => prefetchOrder(queryClient, id),
  });
  const allSelected = items.length > 0 && items.every((o) => selected.has(o.id));
  // COD risk of the undecided orders on this page — one batched lookup (§4.8).
  const risk = useOrderRisk(items);
  const syncProblem = readOnly ? null : sharedCourierSyncError(items);
  const hideSync = (o: AdminOrderListItem) => Boolean(syncProblem && o.courierSyncError === syncProblem.message);

  // Keyboard (the registry's list shortcuts): J/K move the highlighted row, Enter opens it, X selects it. Bound only while
  // focus is inside the table, like DataTable, so nothing else on the page competes for the keys.
  const [focused, setFocused] = useState(false);
  // The courier's own words under the sync banner, one click away so the banner stays one line above the list.
  const [syncDetail, setSyncDetail] = useState(false);
  // Enter/X only while the table itself has focus: on a button inside a row, Enter must stay that button's.
  const [onTable, setOnTable] = useState(false);
  // The highlight follows the ORDER, not the row number: the 30 s refresh hands over a new list, and the row the admin
  // was on must stay highlighted (it clears only when that order leaves the view).
  const [activeId, setActiveId] = useState<string | null>(null);
  const activeIndex = activeId ? items.findIndex((o) => o.id === activeId) : -1;
  const active = activeIndex >= 0 ? items[activeIndex] : undefined;
  useEffect(() => {
    if (!activeId) return;
    prefetchOrder(queryClient, activeId);
    document.querySelector<HTMLElement>(`[data-testid="order-row"][data-order-id="${activeId}"]`)?.scrollIntoView({ block: "nearest" });
  }, [activeId, queryClient]);
  const keys = { enabled: focused && items.length > 0 };
  const moveActive = (step: number) => {
    const from = activeIndex === -1 ? (step > 0 ? -1 : items.length) : activeIndex;
    const next = items[Math.min(Math.max(from + step, 0), items.length - 1)];
    if (next) setActiveId(next.id);
  };
  useShortcut("list.next", () => moveActive(1), keys);
  useShortcut("list.prev", () => moveActive(-1), keys);
  useShortcut("list.open", () => active && onOpen(active.id), { enabled: keys.enabled && onTable && Boolean(active) });
  useShortcut("list.select", () => active && onToggle(active.id), { enabled: keys.enabled && onTable && Boolean(active) && !readOnly });
  // P / B / L on the highlighted row: the packing table's and the booking desk's repeat jobs without the mouse.
  const rowKeys = { enabled: keys.enabled && onTable && Boolean(active) && !readOnly };
  useShortcut("orders.markPacked", () => active && perms.manage && canMarkPacked(active) && commands.markPacked([active]), rowKeys);
  useShortcut(
    "orders.book",
    () => active && !courierBookingBlocker(active) && (perms.courier ? commands.bookCourier(active) : perms.courierNotConnected && commands.explainCourierNotConnected()),
    rowKeys,
  );
  useShortcut("orders.printLabel", () => active && !active.deletedAt && commands.printLabels([active.id]), rowKeys);

  return (
    <>
      {syncProblem && (
        <p role="status" data-testid="courier-sync-banner" className="mt-3 flex items-start gap-2 rounded-xl border border-warning-line bg-warning-soft px-3.5 py-2 text-sm text-warning-fg">
          <AlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0">
            Courier status isn’t updating for {formatCount(syncProblem.count)} orders — usually the courier key needs checking.{" "}
            <Link href="/admin/settings?pane=integrations" className="whitespace-nowrap font-medium underline underline-offset-2">
              Check Integrations
            </Link>
            {perms.courier && notAllowedToRead(syncProblem.message) && (
              <>
                {" "}— or, if these parcels were booked on another courier account (they will never sync here),{" "}
                <button
                  type="button"
                  disabled={commands.pending.external}
                  onClick={() => commands.setCourierExternal(items.filter((o) => o.courierSyncError === syncProblem.message), true)}
                  className="whitespace-nowrap font-medium underline underline-offset-2 disabled:opacity-50"
                >
                  mark these {formatCount(syncProblem.count)} as another account
                </button>
                .
              </>
            )}
            {/* The courier's own words, for whoever fixes it — one click away, quiet, under the plain sentence. */}
            {" "}
            <button
              type="button"
              aria-expanded={syncDetail}
              onClick={() => setSyncDetail((v) => !v)}
              className="ui-hit whitespace-nowrap text-xs font-medium text-warning-fg underline-offset-2 hover:underline"
            >
              {syncDetail ? "Hide courier's message" : "Courier's message"}
            </button>
            {syncDetail && <span className="mt-1 block break-all text-xs text-warning-fg">Courier said: {syncProblem.message}</span>}
          </span>
        </p>
      )}
      {/* One scroller — the page. Scrolling moves the title up out of the way; the filter bar stays pinned under the top bar
          and the column titles pin right under the filter bar, at its measured height (use-sticky-toolbar.ts). The frame
          doesn't clip (overflow visible), or the titles couldn't stick to the page. The 2026-11-19 overlap came from a
          second, inner scroller and a guessed toolbar height. */}
      {layout !== "cards" && (
      <TableContainer className="mt-3 hidden xl:block xl:overflow-visible" scrollClassName="xl:overflow-visible">
        <Table
          aria-label="Orders"
          aria-busy={props.isFetching || undefined}
          tabIndex={0}
          data-density={density}
          className="focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
          onFocus={(e) => {
            setFocused(true);
            setOnTable(e.target === e.currentTarget);
          }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
            setOnTable(false);
          }}
        >
          <TableHead data-pinned-top="" className="sticky top-[calc(var(--density-chrome)+var(--orders-toolbar-h,0px))] z-raised">
            <tr>
              {!readOnly && (
                <TableHeaderCell className="w-10 px-3 py-2.5">
                  <Checkbox checked={allSelected} onChange={onToggleAll} aria-label="Select all orders on this page" />
                </TableHeaderCell>
              )}
              <SortableHeader column="orderNumber" label="Order" props={props} lead={sourceSlot.headerIndent} />
              {shows("product") && <TableHeaderCell className="px-3 py-2.5">Product</TableHeaderCell>}
              <SortableHeader column="customerName" label="Customer" props={props} />
              {shows("payment") && <SortableHeader column="paymentStatus" label="Payment" props={props} className="hidden 2xl:table-cell" />}
              {shows("total") && <SortableHeader column="total" label="Total" props={props} align="right" />}
              <SortableHeader column="status" label="Status" props={props} />
              {/* On a 1280 laptop the courier sits under the status (compact): the full column only fits from 2xl. */}
              {shows("courier") && <TableHeaderCell className="hidden px-3 py-2.5 2xl:table-cell">Courier</TableHeaderCell>}
              {shows("placed") && <SortableHeader column="createdAt" label="Placed" props={props} className="hidden 2xl:table-cell" />}
              <TableHeaderCell align="right" className="px-3 py-2.5">
                <span className="sr-only"><UiText>Actions</UiText></span>
              </TableHeaderCell>
            </tr>
          </TableHead>
          <tbody>
            {isLoading && <TableSkeleton rows={6} cols={columnCount} />}
            {!isLoading && items.length === 0 && <TableMessageRow colSpan={columnCount}>{empty}</TableMessageRow>}
            {items.map((order, index) => (
              <TableRow
                key={order.id}
                className={cn(selected.has(order.id) && "bg-accent/[0.05]", index === activeIndex && "bg-surface-muted outline outline-1 -outline-offset-1 outline-line-strong")}
                data-testid="order-row"
                data-row-index={index}
                data-order-id={order.id}
                data-active={index === activeIndex || undefined}
                {...warm(order.id)}
              >
                {!readOnly && (
                  <TableCell className={pad}>
                    <Checkbox checked={selected.has(order.id)} onChange={() => onToggle(order.id)} aria-label={`Select ${order.orderNumber}`} />
                  </TableCell>
                )}
                <TableCell className={cn("whitespace-nowrap", pad)}>
                  {/* Where it came from: the logo alone, in a fixed slot before the order so every row lines up (an unknown
                      source leaves the slot empty). The order page has the campaign, ad and page. */}
                  <span className={cn("flex items-center", sourceSlot.gap)}>
                    <span className={cn("flex shrink-0 justify-center", sourceSlot.slot)}>
                      <OrderSourceMark source={order.source} size={sourceSlot.size} />
                    </span>
                    <span className="min-w-0">
                      <button type="button" onClick={() => onOpen(order.id)} className="block font-medium text-fg underline-offset-2 hover:text-accent hover:underline">
                        {order.orderNumber}
                      </button>
                      {/* Below 2xl the Placed column folds in here, so the table fits without sideways scrolling. A row is two
                          lines at most: once the order has moved, the line says when (its tooltip keeps the placed time). */}
                      {shows("placed") && density !== "compact" && !hasMoved(order) && (
                        <span className="mt-0.5 block text-xs text-fg-subtle 2xl:hidden">
                          {formatStoreDate(order.createdAt)} · {formatStoreTime(order.createdAt)}
                        </span>
                      )}
                      {/* Sorted by latest activity, an order placed days ago can sit at the top — say when it last moved. */}
                      {density !== "compact" && <MovedLine order={order} />}
                      {/* A problem gets its own line, so the words never widen the column (rows without one stay two lines). */}
                      <span className="mt-1 flex empty:hidden">
                        <AttentionMarker order={order} hideSyncError={hideSync(order)} />
                      </span>
                    </span>
                  </span>
                </TableCell>
                {shows("product") && (
                  <TableCell className={pad}>
                    <ProductCell summary={order.itemsSummary} compact={density === "compact"} />
                    <OwnTagChips tags={order.ownTags} max={2} className="mt-1 flex" />
                    <OwnFieldLines fields={order.ownFields} className="mt-1" />
                  </TableCell>
                )}
                <TableCell className={pad}>
                  <CustomerCell order={order} commands={commands} perms={perms} risk={risk[order.id]} />
                </TableCell>
                {shows("payment") && (
                  <TableCell className={cn("hidden 2xl:table-cell", pad)}>
                    <PaymentBadges method={order.paymentMethod} status={order.paymentStatus} quiet />
                  </TableCell>
                )}
                {shows("total") && (
                  <TableCell align="right" className={cn("font-medium text-fg", pad)}>
                    {formatPrice(order.total)}
                    {/* On a 1280 laptop how it's paid sits under the amount; the Payment column fits from 2xl. */}
                    {shows("payment") && (
                      <div className="mt-1 flex justify-end font-normal 2xl:hidden">
                        <PaymentBadges method={order.paymentMethod} status={order.paymentStatus} layout="inline" quiet />
                      </div>
                    )}
                  </TableCell>
                )}
                <TableCell className={pad}>
                  {/* Pill, then the Packed button under it: side by side they made the column too wide for a laptop. */}
                  <span className="flex flex-col items-start gap-1">
                    <StatusPicker order={order} commands={commands} canManage={perms.manage} canCancel={perms.cancel} />
                    <HoldChip holdUntil={order.holdUntil} />
                    {/* Normally under the product, where there is room for words. */}
                    {!shows("product") && (
                      <>
                        <OwnTagChips tags={order.ownTags} max={2} />
                        <OwnFieldLines fields={order.ownFields} className="max-w-32" />
                      </>
                    )}
                    {/* The packing table's one job: being prepared → Packed, one click (Undo in the toast). */}
                    {perms.manage && order.status === "PROCESSING" && canMarkPacked(order) && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 whitespace-nowrap"
                        disabled={commands.pending.pack}
                        onClick={() => commands.markPacked([order])}
                        aria-label={`Mark ${order.orderNumber} packed`}
                        title="Mark packed (P on the highlighted row)"
                        data-testid="row-mark-packed"
                      >
                        <PackageCheck size={13} /> Packed
                      </Button>
                    )}
                  </span>
                  {shows("courier") && order.courierConsignmentId && !courierEchoesStatus(order) && (
                    <div className="mt-1 2xl:hidden">
                      <CourierCell order={order} compact hideSyncError={hideSync(order)} />
                    </div>
                  )}
                </TableCell>
                {shows("courier") && (
                  <TableCell className={cn("hidden 2xl:table-cell", pad)}>
                    <CourierCell order={order} hideSyncError={hideSync(order)} />
                  </TableCell>
                )}
                {shows("placed") && (
                  <TableCell className={cn("hidden whitespace-nowrap text-fg-muted 2xl:table-cell", pad)}>
                    <span className="block">{formatStoreDate(order.createdAt)}</span>
                    <span className="block text-xs text-fg-subtle">{formatStoreTime(order.createdAt)}</span>
                  </TableCell>
                )}
                <TableCell align="right" className={pad}>
                  <RowActionsMenu order={order} commands={commands} perms={perms} onOpen={onOpen} readOnly={readOnly} />
                </TableCell>
              </TableRow>
            ))}
          </tbody>
        </Table>
      </TableContainer>
      )}

      {layout !== "table" && (
      <div className="mt-3 xl:hidden" aria-busy={props.isFetching || undefined}>
        {/* Design wave D11: the select-all row shows once an order is picked (a card's checkbox), not as a
            standing row above every list; the order count already sits in the status chips, and the selection bar counts what is picked. */}
        {!isLoading && items.length > 0 && (readOnly || items.some((o) => selected.has(o.id))) && (
          readOnly ? (
            <p className="mb-1.5 flex min-h-[40px] items-center px-1 text-sm tabular-nums text-fg-subtle">{formatCount(props.total ?? items.length)} orders</p>
          ) : (
            <label className="mb-1.5 flex min-h-[40px] items-center gap-2.5 px-1 text-sm text-fg-muted">
              <Checkbox checked={allSelected} onChange={onToggleAll} />
              Select all on this page
            </label>
          )
        )}
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 md:gap-3 group-data-[split]/split:md:grid-cols-1">
          {isLoading &&
            Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="ui-card h-36 ui-skeleton" aria-hidden="true" />
            ))}
          {!isLoading && items.length === 0 && <div className="ui-card col-span-full">{empty}</div>}
          {items.map((order) => {
            const canBook = (perms.courier || perms.courierNotConnected) && !courierBookingBlocker(order);
            // A pending order's first job is the confirmation call, so Confirm leads the card while it is a legal move.
            const canConfirm = perms.manage && !order.deletedAt && order.status === "PENDING" && allowedNextOrderStatuses(order.status).includes("CONFIRMED");
            // Booked and being prepared: the next job is packing it.
            const canPack = perms.manage && order.status === "PROCESSING" && canMarkPacked(order);
            return (
              // The wrapper lets the browser skip a card that is off screen (ui-list-lazy); its padding keeps the card's
              // shadow and selection ring inside the box that containment clips to.
              <div key={order.id} className="ui-list-lazy -m-1 flex p-1">
              <article
                aria-label={`Order ${order.orderNumber}`}
                aria-current={openId === order.id ? "true" : undefined}
                data-detail-key={order.id}
                data-testid="order-card"
                className={cn(
                  "relative flex min-w-0 flex-1 flex-col rounded-xl border border-line bg-surface p-3 shadow",
                  // Opened beside the list (tablet): its row scrolls clear of the pinned filter bar and is marked.
                  "scroll-mb-4 scroll-mt-[calc(var(--density-chrome)+var(--orders-toolbar-h,0px)+1rem)]",
                  openId === order.id && "border-accent bg-accent/[0.03]",
                  selected.has(order.id) && "ring-2 ring-accent/40",
                )}
              >
                {/* A Mail-style row: who and how much, then the order and when, then what they bought. The name's button
                    stretches over the card, so a tap anywhere opens the order; the controls sit above it. */}
                <div className="flex items-start gap-1">
                  {/* 44px hit area around the 16px box: selecting cards for a bulk action is a thumb job. */}
                  {!readOnly && (
                    <label className="relative z-[1] -my-2.5 -ml-2.5 flex h-11 w-10 shrink-0 cursor-pointer items-center justify-center">
                      <Checkbox checked={selected.has(order.id)} onChange={() => onToggle(order.id)} aria-label={`Select ${order.orderNumber}`} />
                    </label>
                  )}
                  <div className="min-w-0 flex-1">
                    <button type="button" onClick={() => onOpen(order.id)} className="block w-full text-left after:absolute after:inset-0 after:rounded-xl">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="truncate text-base font-semibold text-fg">{order.customerName}</span>
                        <span className="shrink-0 text-base font-semibold tabular-nums text-fg">{formatPrice(order.total)}</span>
                      </span>
                      {/* Source, the order number (never cut), when (shortens first), then how it is paid — which drops to its own line rather than cut the number. */}
                      <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-fg-subtle">
                        <span className="flex empty:hidden"><OrderSourceMark source={order.source} size={16} /></span>
                        <span className="whitespace-nowrap tabular-nums">{order.orderNumber}</span>
                        <span className="min-w-[3.5rem] flex-1 basis-0 truncate">· {cardDate(order.createdAt)}, {formatStoreTime(order.createdAt)}</span>
                        <span className="ml-auto"><PaymentBadges method={order.paymentMethod} status={order.paymentStatus} layout="inline" quiet /></span>
                      </span>
                    </button>
                    {/* The goods, then what to watch for, then the rest of the actions: one line, so a card is four lines. */}
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <span className="min-w-0 flex-1"><CardItems summary={order.itemsSummary} /></span>
                      <span className="flex max-w-[45%] shrink-0 items-center gap-1 empty:hidden">
                        <OrderRiskBadge risk={risk[order.id]} iconOnly />
                        <AttentionMarker order={order} hideSyncError={hideSync(order)} short />
                      </span>
                      <span className="relative z-[1] -mr-1.5 shrink-0">
                        <RowActionsMenu order={order} commands={commands} perms={perms} onOpen={onOpen} readOnly={readOnly} />
                      </span>
                    </div>
                  </div>
                </div>

                {/* Where it stands on the left; on the right a call and the one most common next step, a solid button
                    (ChatGPT concept 12). The row has the card's full width, so both fit on one line. */}
                <OwnTagChips tags={order.ownTags} max={2} className="mt-2 flex" />
                <OwnFieldLines fields={order.ownFields} className="mt-2 max-w-full" />
                <div className="relative z-[1] mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-2">
                  {/* When the chips wrap on a touch screen, the lines sit far enough apart that the courier record's
                      44px touch area doesn't reach up over the status button. */}
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 [@media(pointer:coarse)]:gap-y-3.5">
                    <StatusPicker order={order} commands={commands} canManage={perms.manage} canCancel={perms.cancel} card />
                    <HoldChip holdUntil={order.holdUntil} />
                    {order.courierConsignmentId && !courierEchoesStatus(order) && <CourierCell order={order} compact hideSyncError={hideSync(order)} />}
                    {/* Every card shows the score (or the check); nothing only when no courier is connected and it was never checked. */}
                    {(order.deliveryScore || (perms.manage && perms.courierConfigured)) && (
                      <CourierTrustBadge
                        score={order.deliveryScore}
                        history={risk[order.id]?.history}
                        onCheck={perms.manage && perms.courierConfigured ? () => commands.checkDeliveryScore([order], true) : undefined}
                        checking={commands.pending.scoreOrderId === order.id}
                      />
                    )}
                  </div>
                  <div className="ml-auto flex shrink-0 items-center gap-1">
                  {!order.deletedAt && (
                    <CallLink
                      phone={order.customerPhone}
                      name={order.customerName}
                      orderId={order.id}
                      aria-label={`Call ${order.customerName} on ${order.customerPhone}`}
                      title={order.customerPhone}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-accent transition-colors duration-fast hover:bg-accent/10 active:bg-accent/15"
                    >
                      <Phone size={16} aria-hidden="true" />
                    </CallLink>
                  )}
                  {/* Beside an open order the narrow list is for choosing; the open order has the buttons. */}
                  <span className="flex empty:hidden group-data-[split]/split:hidden">
                  {order.deletedAt ? (
                    perms.trash ? (
                      <Button variant="outline" size="sm" onClick={() => commands.restore(order)}>
                        <RotateCcw size={13} /> Restore
                      </Button>
                    ) : null
                  ) : canConfirm ? (
                    // Opens the order on its call panel: a confirmation is recorded with its call outcome (Change status still
                    // confirms without one).
                    <Button size="sm" onClick={() => onOpen(order.id)}>
                      <Check size={13} className="max-sm:hidden" /> Confirm
                    </Button>
                  ) : canPack ? (
                    <Button size="sm" disabled={commands.pending.pack} onClick={() => commands.markPacked([order])} data-testid="card-mark-packed">
                      <PackageCheck size={13} /> Packed
                    </Button>
                  ) : canBook ? (
                    <Button
                      size="sm"
                      disabled={commands.pending.book}
                      onClick={() => (perms.courier ? commands.bookCourier(order) : commands.explainCourierNotConnected())}
                    >
                      <Truck size={13} /> Book courier
                    </Button>
                  ) : null}
                  </span>
                  </div>
                </div>
              </article>
              </div>
            );
          })}
        </div>
      </div>
      )}
    </>
  );
});
