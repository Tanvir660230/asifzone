"use client";

import { useMemo, useRef, useState } from "react";
import { ChevronDown, ClipboardList, MoreHorizontal, Package, PackageCheck, PackageOpen, Printer, RefreshCw, RotateCcw, ShieldCheck, Trash2, Truck } from "lucide-react";
import { courierBookingBlocker, type AdminOrderListItem, type OrderStatus } from "@clothing-brand/shared";
import { BulkActionBar } from "@/components/ui/bulk-action-bar";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Popover } from "@/components/ui/popover";
import { DropdownMenu, type DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { OrderStatusIcon } from "@/components/admin/order-status-icon";
import { OwnTagPicker } from "@/components/admin/own-tags/own-tag-picker";
import { formatPrice, orderStatusLabel } from "@/lib/format";
import { ORDER_STATUSES, nextStatusesFor, type OrderPermissions } from "./order-domain";
import { canMarkPacked, type OrderCommands } from "./use-order-commands";
import { BulkReceiveDialog } from "./bulk-receive-dialog";
import { UiText } from "@/components/ui/ui-text";

/** Orders whose parcel may be on its way back to the shop (the customer refused it, or it was cancelled after booking). */
const MAY_COME_BACK = new Set<OrderStatus>(["SHIPPED", "PARTIALLY_DELIVERED", "RETURNED", "CANCELLED"]);

/** Bulk actions for the selected orders, on the shared BulkActionBar. Every action reports per-order results. */
export function OrdersBulkBar({
  orders,
  view,
  commands,
  perms,
  onClear,
}: {
  orders: AdminOrderListItem[];
  view: "active" | "trash";
  commands: OrderCommands;
  perms: OrderPermissions;
  onClear: () => void;
}) {
  const [statusOpen, setStatusOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // The parcels are fixed when the dialog opens: once received they leave this list (and the selection), but the dialog
  // must stay to show what happened.
  const [receiving, setReceiving] = useState<string[] | null>(null);
  const comingBack = orders.filter((o) => o.courierConsignmentId && MAY_COME_BACK.has(o.status));
  const packable = orders.filter(canMarkPacked);
  // Only what can actually go: booking the rest would open a confirm and come back as a list of refusals.
  const bookable = orders.filter((o) => !courierBookingBlocker(o));
  const booked = orders.filter((o) => o.courierConsignmentId);
  // What the selection is worth — a rider handover or a courier batch is checked against this figure.
  const total = orders.reduce((s, o) => s + Number(o.total), 0);
  const statusRef = useRef<HTMLButtonElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);

  // Only statuses at least one selected order may legally move to, with how many can.
  const reachable = useMemo(() => {
    const counts = new Map<OrderStatus, number>();
    for (const o of orders) for (const s of nextStatusesFor(o.status, perms)) counts.set(s, (counts.get(s) ?? 0) + 1);
    return ORDER_STATUSES.filter((s) => counts.has(s)).map((s) => ({ status: s, count: counts.get(s)! }));
  }, [orders, perms]);

  const more: DropdownMenuItem[] = [
    ...(perms.courier ? [{ label: "Sync courier status", icon: RefreshCw, onClick: () => commands.bulkSync(orders), disabled: commands.pending.sync }] : []),
    ...(perms.returns && comingBack.length ? [{ label: "These came back…", icon: PackageOpen, onClick: () => setReceiving(comingBack.map((o) => o.id)) }] : []),
    ...(perms.manage && perms.courierConfigured ? [{ label: "Check delivery score", icon: ShieldCheck, onClick: () => commands.checkDeliveryScore(orders), disabled: commands.pending.score }] : []),
  ];

  return (
    <>
      <BulkActionBar
        count={orders.length}
        itemLabel="orders"
        onClear={onClear}
        summary={
          <span data-testid="bulk-total" title="Total of the selected orders">
            {formatPrice(total)}
          </span>
        }
      >
        {view === "active" ? (
          <>
            {perms.manage && (
              <>
                <Button ref={statusRef} variant="outline" size="sm" onClick={() => setStatusOpen((v) => !v)} aria-haspopup="menu" aria-expanded={statusOpen} disabled={reachable.length === 0}>
                  Set status <ChevronDown size={13} aria-hidden="true" />
                </Button>
                <Popover open={statusOpen} onClose={() => setStatusOpen(false)} anchorRef={statusRef} align="start" role="menu" aria-label="Move selected orders to" className="w-64 p-1.5">
                  {reachable.map(({ status, count }) => (
                    <button
                      key={status}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setStatusOpen(false);
                        commands.requestStatusChange(orders, status);
                      }}
                      className="ui-menu-item"
                    >
                      <OrderStatusIcon status={status} size={14} className="shrink-0" />
                      <span className="flex-1"><UiText>{orderStatusLabel(status)}</UiText></span>
                      <span className="text-xs tabular-nums opacity-70">
                        {count} of {orders.length}
                      </span>
                    </button>
                  ))}
                </Popover>
              </>
            )}
            {perms.manage && packable.length > 0 && (
              <Button variant="outline" size="sm" loading={commands.pending.pack} onClick={() => commands.markPacked(packable)} data-testid="bulk-mark-packed">
                {!commands.pending.pack && <Package size={14} />} Mark packed
                {packable.length < orders.length && <span className="text-xs tabular-nums text-fg-subtle">{packable.length} of {orders.length}</span>}
              </Button>
            )}
            {(perms.courier || perms.courierNotConnected) && bookable.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                loading={commands.pending.book}
                onClick={() => (perms.courier ? commands.bulkBook(bookable) : commands.explainCourierNotConnected())}
                data-testid="bulk-book"
              >
                {!commands.pending.book && <Truck size={14} />} Book courier
                {bookable.length < orders.length && <span className="text-xs tabular-nums text-fg-subtle">{bookable.length} of {orders.length}</span>}
              </Button>
            )}
            {perms.scan && booked.length > 0 && (
              <Button variant="outline" size="sm" loading={commands.pending.handOver} onClick={() => commands.handOver(booked)}>
                {!commands.pending.handOver && <PackageCheck size={14} />} Rider took these
                {booked.length < orders.length && <span className="text-xs tabular-nums text-fg-subtle">{booked.length} of {orders.length}</span>}
              </Button>
            )}
            {perms.manage && <OwnTagPicker kind="orders" rows={orders} />}
            <Button variant="outline" size="sm" onClick={() => commands.openPickList(orders.map((o) => o.id))}>
              <ClipboardList size={14} /> Pick list
            </Button>
            <Button variant="outline" size="sm" onClick={() => commands.printLabels(orders.map((o) => o.id))}>
              <Printer size={14} /> Print labels
            </Button>
            {more.length > 0 && (
              <>
                <IconButton ref={moreRef} variant="outline" size="md" aria-label="More bulk actions" aria-haspopup="menu" aria-expanded={moreOpen} onClick={() => setMoreOpen((v) => !v)}>
                  <MoreHorizontal size={16} />
                </IconButton>
                <DropdownMenu open={moreOpen} onClose={() => setMoreOpen(false)} anchorRef={moreRef} items={more} align="end" label="More bulk actions" />
              </>
            )}
            {perms.trash && (
              <Button variant="destructive" size="sm" loading={commands.pending.trash} onClick={() => commands.bulkTrash(orders)}>
                <Trash2 size={14} /> Trash
              </Button>
            )}
          </>
        ) : perms.trash ? (
          <>
            <Button variant="outline" size="sm" loading={commands.pending.restore} onClick={() => commands.bulkRestore(orders)}>
              <RotateCcw size={14} /> Restore
            </Button>
            <Button variant="destructive" size="sm" loading={commands.pending.purge} onClick={() => commands.bulkPurge(orders)}>
              <Trash2 size={14} /> Delete forever
            </Button>
          </>
        ) : null}
      </BulkActionBar>
      <BulkReceiveDialog open={receiving !== null} orderIds={receiving ?? []} onClose={() => setReceiving(null)} onDone={onClear} />
    </>
  );
}
