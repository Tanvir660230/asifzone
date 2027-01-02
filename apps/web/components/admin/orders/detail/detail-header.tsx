"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Archive, ArrowRight, ChevronDown, ExternalLink, FileText, MoreHorizontal, Printer, RotateCcw, Trash2 } from "lucide-react";
import { primaryOrderAction, type Order } from "@clothing-brand/shared";
import { Alert } from "@/components/ui/alert";
import { BackLink } from "@/components/ui/back-link";
import { Button, buttonVariants } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Popover } from "@/components/ui/popover";
import { DropdownMenu, type DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { OrderStatusIcon } from "@/components/admin/order-status-icon";
import { OwnTagChips } from "@/components/admin/own-tags/own-tag-chips";
import { OwnTagPicker } from "@/components/admin/own-tags/own-tag-picker";
import { formatPrice, formatStoreDateTime, orderStatusLabel } from "@/lib/format";
import { OrderStatusBadge, PaymentBadges } from "../order-badges";
import { OrderProgress } from "./order-progress";
import { OrderHoldBanner, PutOnHoldButton } from "./order-hold";
import { PriceApprovalNotice } from "./price-approval-notice";
import { cn } from "@/lib/utils";
import { nextStatusesFor, type OrderPermissions } from "../order-domain";
import type { OrderCommands } from "../use-order-commands";
import { UiText } from "@/components/ui/ui-text";


/** 1 — identity and status: number, status, when, how it's paid; the next step and the status control; document and
 * Trash actions. */
export function DetailHeader({
  order,
  variant,
  commands,
  perms,
  onClose,
}: {
  order: Order;
  variant: "page" | "drawer";
  commands: OrderCommands;
  perms: OrderPermissions;
  onClose: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);
  const deleted = Boolean(order.deletedAt);
  const canChangeStatus = perms.manage && !deleted;
  const { primary, show: canPrimary, run: runPrimary, callFirst } = usePrimaryOrderAction(order, perms, commands);
  const Heading = variant === "page" ? "h1" : "h2";

  const menu: DropdownMenuItem[] = !perms.trash
    ? []
    : deleted
      ? [
          { label: "Restore", icon: RotateCcw, onClick: () => commands.restore(order) },
          { label: "Delete permanently", icon: Trash2, destructive: true, onClick: () => commands.purge(order) },
        ]
      : [{ label: "Move to Trash", icon: Trash2, destructive: true, onClick: () => commands.trash(order) }];

  const title = (
    <div className="flex min-w-0 flex-wrap items-center gap-2.5">
      <Heading className="text-2xl font-semibold tracking-tight text-fg sm:leading-10">{order.orderNumber}</Heading>
      <OrderStatusBadge status={order.status} />
    </div>
  );
  const primaryButton = primary && canPrimary && (
    <Button
      size="sm"
      onClick={runPrimary}
      loading={primary.kind === "book_courier" && commands.pending.book}
      // Beside the list on a tablet a pending order's call card is right below, with the same button.
      className={variant === "drawer" && callFirst ? "group-data-[split]/split:hidden" : undefined}
    >
      {primary.label} <ArrowRight size={14} aria-hidden="true" />
    </Button>
  );

  return (
    <>
    {/* On desktop the toolbar's breadcrumb (Orders › Order) is the way back. */}
    {variant === "page" && (
      <div data-back-link="" className="md:hidden">
        <BackLink onClick={onClose} label="Back to Orders" />
      </div>
    )}
    {/* From a tablet up, the order page's next step stays in one place: top right, and still there while the page scrolls.
        A phone pins the same action at the bottom instead (OrderPhoneActionBar). */}
    {variant === "page" && (
      <div data-testid="order-next-step" className="flex items-center justify-between gap-3 md:sticky md:top-chrome md:z-raised md:!-mt-2 md:-mx-page md:bg-canvas md:px-page md:py-2">
        {title}
        <div className="flex shrink-0 items-center gap-2 max-md:hidden print:hidden">
          {canChangeStatus && <ChangeStatusButton order={order} perms={perms} commands={commands} />}
          {primaryButton}
        </div>
      </div>
    )}
    <header className={cn("flex flex-col gap-4", variant === "page" && "!mt-1.5 md:!mt-0")}>
      {deleted && (
        <Alert
          variant="danger"
          title="This order is in Trash"
          action={
            perms.trash ? (
              <Button variant="outline" size="sm" onClick={() => commands.restore(order)} loading={commands.pending.restore}>
                <RotateCcw size={14} /> Restore
              </Button>
            ) : undefined
          }
        >
          Moved on {formatStoreDateTime(order.deletedAt!)}. Restore it to make changes.
        </Alert>
      )}

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          {variant === "drawer" && title}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-fg-muted">
            {/* What the order is worth sits beside how it is paid, above the fold (design programme 2026-12-24, ChatGPT concept 03). */}
            <span className="font-semibold tabular-nums text-fg" data-testid="order-header-total">{formatPrice(order.total)}</span>
            <span>Placed {formatStoreDateTime(order.createdAt)}</span>
            <PaymentBadges method={order.paymentMethod} status={order.paymentStatus} layout="inline" />
            {order.inHistory && (
              <Link href="/admin/orders/history" data-testid="order-in-history" className="inline-flex items-center gap-1 text-fg-muted underline-offset-2 hover:text-fg hover:underline">
                <Archive size={13} aria-hidden="true" /> Finished · in Order history
              </Link>
            )}
            {order.exchangeOf && (
              <span>
                Replacement for{" "}
                <Link href={`/admin/orders/${order.exchangeOf.order.id}`} className="font-medium text-info-fg hover:underline">
                  {order.exchangeOf.order.orderNumber}
                </Link>
              </span>
            )}
          </div>
          {Boolean(order.ownTags?.length || order.customerOwnTags?.length) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="order-own-tags">
              <OwnTagChips tags={order.ownTags} />
              {Boolean(order.customerOwnTags?.length) && (
                <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-fg-muted">
                  <UiText>Customer</UiText> <OwnTagChips tags={order.customerOwnTags} />
                </span>
              )}
            </div>
          )}
        </div>
        {variant === "drawer" && (
          <span className="hidden items-center gap-1.5 text-xs text-fg-subtle xl:flex" aria-hidden="true">
            <kbd className="rounded border border-line px-1 py-0.5 font-sans">↑</kbd>
            <kbd className="rounded border border-line px-1 py-0.5 font-sans">↓</kbd> next / previous ·
            <kbd className="rounded border border-line px-1 py-0.5 font-sans">Esc</kbd> close
          </span>
        )}
      </div>

      {!deleted && <OrderProgress order={order} />}

      <OrderHoldBanner order={order} perms={perms} />
      <PriceApprovalNotice orderId={order.id} />

      <div data-phone-row="" className="flex flex-wrap items-center gap-2 group-data-[split]/split:flex-nowrap group-data-[split]/split:overflow-x-auto group-data-[split]/split:[scrollbar-width:none] group-data-[split]/split:[&>*]:shrink-0" data-testid="order-actions">
        {variant === "drawer" && primaryButton}
        {canChangeStatus && <ChangeStatusButton order={order} perms={perms} commands={commands} className={variant === "page" ? "md:hidden" : undefined} />}
        {!deleted && <PutOnHoldButton order={order} perms={perms} />}
        <Link href={`/admin/orders/${order.id}/invoice`} target="_blank" className={buttonVariants({ variant: "outline", size: "sm" })}>
          <FileText size={14} /> <UiText>Invoice</UiText>
        </Link>
        {!deleted && (
          <Button variant="outline" size="sm" onClick={() => commands.printLabels([order.id])}>
            <Printer size={14} /> Label
          </Button>
        )}
        {canChangeStatus && <OwnTagPicker kind="orders" rows={[order]} />}
        {variant === "drawer" && (
          <Link href={`/admin/orders/${order.id}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
            <ExternalLink size={14} /> <UiText>Full page</UiText>
          </Link>
        )}
        {menu.length > 0 && (
          <>
            <IconButton ref={menuRef} variant="outline" aria-label="More order actions" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>
              <MoreHorizontal size={16} />
            </IconButton>
            <DropdownMenu open={menuOpen} onClose={() => setMenuOpen(false)} anchorRef={menuRef} items={menu} align="end" />
          </>
        )}
      </div>
    </header>
    </>
  );
}

/** The moves this order may make, in a menu. */
function ChangeStatusButton({ order, perms, commands, className }: { order: Order; perms: OrderPermissions; commands: OrderCommands; className?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const allowed = nextStatusesFor(order.status, perms);
  if (!allowed.length) return null;
  return (
    <>
      <Button ref={ref} variant="outline" size="sm" className={className} onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open}>
        Change status <ChevronDown size={13} aria-hidden="true" />
      </Button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={ref} align="start" className="w-64 p-1.5">
        <p className="px-2.5 pb-1.5 pt-1 text-xs font-semibold text-fg-subtle">From {orderStatusLabel(order.status)} to</p>
        <div role="menu" aria-label={`Move ${order.orderNumber} to`}>
          {allowed.map((s) => (
            <button
              key={s}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                commands.requestStatusChange([order], s);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-fg hover:bg-accent/[0.04]"
            >
              <OrderStatusIcon status={s} size={14} className="text-fg-subtle" />
              <UiText>{orderStatusLabel(s)}</UiText>
            </button>
          ))}
        </div>
        <p className="border-t border-line-subtle px-2.5 pb-1 pt-2 text-xs text-fg-subtle">Only moves the order workflow allows are listed.</p>
      </Popover>
    </>
  );
}

/** Blueprint V2 K6: the order's one obvious next step (shared primaryOrderAction), offered only when this admin may do
 * it. Status moves open the status dialog; Book courier books; Reconcile / Record refund take you to that section. */
export function usePrimaryOrderAction(order: Order, perms: OrderPermissions, commands: OrderCommands) {
  const deleted = Boolean(order.deletedAt);
  const next = deleted ? null : primaryOrderAction(order, { courierAvailable: perms.courierConfigured });
  // A pending order is confirmed on a call: the button leads to the call panel, so every confirmation leaves its call
  // outcome (who, when, what the customer said). Confirming without a call stays under Change status.
  const callFirst = next?.kind === "transition" && next.to === "CONFIRMED" && order.status === "PENDING";
  const primary = callFirst && next ? { ...next, label: "Call & confirm" } : next;
  const show =
    primary !== null &&
    (primary.kind === "transition" ? perms.manage : primary.kind === "book_courier" ? perms.courier : primary.kind === "record_refund" ? perms.refunds : perms.manage);
  const goTo = (testId: string) => document.querySelector(`[data-testid="${testId}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  function run() {
    if (!primary) return;
    const callPanel = callFirst ? document.querySelector('[data-testid="order-call-panel"]') : null;
    if (callPanel) {
      // An instant jump, then focus on the call button: a smooth scroll here was cancelled or started seconds late
      // (Chromium, with focus moving during it), which left "Call & confirm" looking like it did nothing.
      callPanel.scrollIntoView({ block: "start" });
      (callPanel.querySelector("a[href^='tel:'], button") as HTMLElement | null)?.focus({ preventScroll: true });
    } else if (primary.kind === "transition") commands.requestStatusChange([order], primary.to);
    else if (primary.kind === "book_courier") void commands.bookCourier(order);
    else if (primary.kind === "reconcile") goTo("partial-delivery");
    else goTo("order-payments");
  }
  return { primary, show, run, callFirst };
}

/** A Pending order opens on its call card. While that card is on screen a pinned "Call & confirm" only repeats the Call
 * button right above it — two black buttons for one job (audit 2026-12-17); the bar returns once the card scrolls away. */
function useCallCardInView(watch: boolean) {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const card = watch ? document.querySelector('[data-testid="order-call-panel"]') : null;
    if (!card) {
      setInView(false);
      return;
    }
    const io = new IntersectionObserver(([entry]) => setInView(Boolean(entry?.isIntersecting)));
    io.observe(card);
    return () => io.disconnect();
  }, [watch]);
  return inView;
}

/** Phones (K6): the primary action pinned above the tab bar while the order scrolls. */
export function OrderPhoneActionBar({ order, perms, commands }: { order: Order; perms: OrderPermissions; commands: OrderCommands }) {
  const { primary, show, run, callFirst } = usePrimaryOrderAction(order, perms, commands);
  const callCardInView = useCallCardInView(callFirst);
  if (!primary || !show || callCardInView) return null;
  return (
    <div data-hide-on-keyboard="" className="sticky bottom-[var(--call-lift,0px)] z-raised -mx-4 mt-6 border-t border-line bg-canvas/90 px-4 py-3 backdrop-blur md:hidden print:hidden">
      <Button className="w-full" onClick={run} loading={primary.kind === "book_courier" && commands.pending.book}>
        {primary.label} <ArrowRight size={16} aria-hidden="true" />
      </Button>
    </div>
  );
}
