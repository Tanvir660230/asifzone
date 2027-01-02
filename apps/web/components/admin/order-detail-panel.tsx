"use client";

import { useShowsOrder } from "@/components/admin/softphone/call-surface";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { SearchX } from "lucide-react";
import { ErrorState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import { ApiError } from "@/lib/api-client";
import { orderAttention, orderKeys, useOrderPermissions } from "@/components/admin/orders/order-domain";
import { useOrderCommands } from "@/components/admin/orders/use-order-commands";
import { useOrderDetailCommands } from "@/components/admin/orders/detail/use-order-detail-commands";
import { DetailHeader, OrderPhoneActionBar } from "@/components/admin/orders/detail/detail-header";
import { OwnFieldsCard } from "@/components/admin/own-fields/own-fields-card";
import { CustomerSection } from "@/components/admin/orders/detail/customer-section";
import { CourierRecordSection } from "@/components/admin/orders/courier-record";
import { ItemsSection } from "@/components/admin/orders/detail/items-section";
import { PaymentsSection } from "@/components/admin/orders/detail/payments-section";
import { DeliverySection } from "@/components/admin/orders/detail/delivery-section";
import { CallPanel } from "@/components/admin/orders/detail/call-panel";
import { ActivityTimeline } from "@/components/admin/orders/detail/activity-timeline";
import { AttentionPanel, NotesSection, ReturnsSection } from "@/components/admin/orders/detail/notes-returns";
import { RecordTasks } from "@/components/admin/tasks/record-tasks";
import { ChangesSection } from "@/components/admin/orders/detail/changes-section";
import { ExchangeSection } from "@/components/admin/orders/detail/exchange-section";
import { AccountingSection } from "@/components/admin/orders/detail/accounting-section";
import { CourierCostsSection } from "@/components/admin/orders/detail/courier-costs-section";
import { ModifyOrderDialog } from "@/components/admin/orders/detail/modify-order-dialog";
import { ItemReturnDialog } from "@/components/admin/orders/detail/item-return-dialog";
import { PriceAdjustDialog } from "@/components/admin/orders/detail/price-adjust-dialog";
import { NextCallBar } from "@/components/admin/orders/detail/next-call-bar";
import { CONFIRMATION_OUTCOME_LABELS, type ConfirmationOutcome } from "@clothing-brand/shared";
import { UiText, useUiWords } from "@/components/ui/ui-text";

interface OrderDetailPanelProps {
  orderId: string;
  /** "Back to orders" (page) / drawer close (drawer) — also called after a permanent delete. */
  onClose: () => void;
  /** "page": the standalone /admin/orders/[id] route, two columns on wide screens. "drawer": the list's slide-in, one column. */
  variant?: "page" | "drawer";
  /** Open another order in place (the list's drawer); the page navigates to it. */
  onOpenOrder?: (id: string) => void;
}

/** The one order-detail implementation, shared by the orders list's drawer and the full /admin/orders/[id] page. It
 * fetches the order (GET /api/orders/:id — auto-syncs a stale courier status, carries the payment ledger, returns,
 * courier losses) and lays out the sections; each section renders server data and issues commands. */
export function OrderDetailPanel({ orderId, onClose, variant = "page", onOpenOrder }: OrderDetailPanelProps) {
  const say = useUiWords();
  const perms = useOrderPermissions();
  // On screen in full: a call about this order may shrink to its slim bar on a phone (softphone-dock).
  useShowsOrder(orderId);
  const commands = useOrderCommands({ onPurged: onClose });
  const detail = useOrderDetailCommands(orderId);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: orderKeys.detail(orderId), queryFn: () => adminOrdersApi.getOrder(orderId) });
  // Order-adjustment dialogs (docs/ORDER_ADJUSTMENTS.md): change the order / record an item-level return / adjust the
  // price — each also opened straight from the confirmation call.
  const [dialog, setDialog] = useState<"modify" | "return" | "price" | null>(null);
  useEffect(() => setDialog(null), [orderId]);
  // Next customer: offered once this pending order is dealt with here — a call written down, or the order leaving
  // Pending however it was moved (Change status, the phone's bottom button, the call panel).
  const [dealt, setDealt] = useState<string | null>(null);
  const seenStatus = useRef<{ id: string; status: string } | null>(null);
  // Hidden for this order: the refetched status (PENDING → CONFIRMED) often lands after the call outcome already showed
  // the bar, and must not bring it back once it was hidden.
  const hiddenFor = useRef<string | null>(null);
  const status = data?.order.status;
  useEffect(() => {
    if (!status) return;
    const prev = seenStatus.current;
    if (prev?.id === orderId && prev.status === "PENDING" && status !== "PENDING" && hiddenFor.current !== orderId) setDealt(status === "CONFIRMED" ? "Confirmed" : status === "CANCELLED" ? "Cancelled" : "Done");
    if (prev?.id !== orderId) {
      setDealt(null);
      hiddenFor.current = null;
    }
    seenStatus.current = { id: orderId, status };
  }, [orderId, status]);
  const recorded = (outcome: ConfirmationOutcome | "SCHEDULED") => {
    hiddenFor.current = null;
    setDealt(outcome === "CONFIRMED" ? "Confirmed" : outcome === "DECLINED" ? "Cancelled" : outcome === "SCHEDULED" ? "Scheduled" : `${CONFIRMATION_OUTCOME_LABELS[outcome]} · saved`);
  };

  const outer = variant === "page" ? "space-y-5" : "space-y-4 p-4 sm:p-5";

  if (error) {
    const notFound = error instanceof ApiError && error.status === 404;
    return (
      <div className={outer}>
        {notFound ? (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <SearchX size={28} className="text-line-strong" aria-hidden="true" />
            <p className="text-sm text-fg-muted"><UiText>This order no longer exists — it may have been permanently deleted.</UiText></p>
            <Button variant="outline" size="sm" onClick={onClose}>
              Back to orders
            </Button>
          </div>
        ) : (
          <ErrorState description="The order couldn't be loaded." onRetry={() => refetch()} />
        )}
      </div>
    );
  }

  if (isLoading || !data) {
    return (
      <div className={outer} aria-busy="true" aria-label={say("Loading order")}>
        <div className="space-y-4">
          <div className="h-20 rounded-xl ui-skeleton" />
          <div className="h-32 rounded-xl ui-skeleton" />
          <div className="h-48 rounded-xl ui-skeleton" />
        </div>
      </div>
    );
  }

  const { order } = data;
  const attention = orderAttention(order);
  // A Pending order is opened to be called: on a phone its call card (call button, what to read back, what happened)
  // comes first, then who the customer is — not a screen of customer and courier cards before it.
  const callFirst = order.status === "PENDING" && perms.manage && !order.deletedAt;
  const sections = {
    customer: <CustomerSection order={order} detail={detail} perms={perms} stacked={variant === "page"} />,
    // The Courier record (2026-12-08): Steadfast parcels + this store's history + reports, one verdict.
    courier: order.deletedAt ? null : (
      <CourierRecordSection
        order={order}
        canCheck={perms.manage && perms.courierConfigured}
        canAskAdvance={perms.recordPayment}
        onCheck={() => commands.checkDeliveryScore([order], true)}
        checking={commands.pending.scoreOrderId === order.id}
      />
    ),
    items: <ItemsSection order={order} perms={perms} onAdjustPrice={() => setDialog("price")} />,
    payments: <PaymentsSection order={order} detail={detail} perms={perms} confirm={commands.confirm} />,
    delivery: <DeliverySection order={order} commands={commands} detail={detail} perms={perms} />,
    // Order Operations phase 3: the confirmation call panel (outcomes, retries, escalation, call history).
    followUp: <CallPanel order={order} perms={perms} commands={commands} onChangeOrder={() => setDialog("modify")} onAdjustPrice={() => setDialog("price")} onRecorded={recorded} />,
    timeline: <ActivityTimeline order={order} />,
    ownFields: <OwnFieldsCard key={order.id} place="orders" recordId={order.id} held={order.ownFields} canEdit={perms.manage && !order.deletedAt} />,
    notes: <NotesSection order={order} detail={detail} perms={perms} />,
    // My work: follow-ups on this order (call back at 4 pm, send the exchange on Sunday…).
    tasks: order.deletedAt ? null : <RecordTasks type="ORDER" id={order.id} label={order.orderNumber} />,
    returns: <ReturnsSection order={order} perms={perms} />,
    changes: <ChangesSection order={order} perms={perms} onModify={() => setDialog("modify")} onReturn={() => setDialog("return")} />,
    exchanges: <ExchangeSection order={order} perms={perms} />,
    accounting: <AccountingSection order={order} />,
    courierCosts: <CourierCostsSection order={order} />,
  };

  return (
    <div className={outer} data-testid="order-detail">
      <DetailHeader order={order} variant={variant} commands={commands} perms={perms} onClose={onClose} />
      <AttentionPanel items={attention} />

      {variant === "page" ? (
        // Wide screens: two columns. Below lg the columns dissolve (display: contents) and each section takes its place
        // in call order — who the customer is, their courier record and the call come before the items, so a phone
        // operator calls without scrolling past the whole order first.
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)]">
          <div className="min-w-0 max-lg:contents lg:space-y-5">
            <Slot order={4}>{sections.items}</Slot>
            <Slot order={5}>{sections.changes}</Slot>
            <Slot order={6}>{sections.exchanges}</Slot>
            <Slot order={7}>{sections.payments}</Slot>
            <Slot order={8}>{sections.delivery}</Slot>
            <Slot order={9}>{sections.courierCosts}</Slot>
            <Slot order={10}>{sections.timeline}</Slot>
          </div>
          <aside className="min-w-0 max-lg:contents lg:space-y-5" aria-label={say("Customer, follow-up and notes")}>
            {/* On a wide screen too the call leads the side column for a Pending order (it was third, below the fold). */}
            {callFirst && <Slot order={1}>{sections.followUp}</Slot>}
            <Slot order={callFirst ? 2 : 1}>{sections.customer}</Slot>
            <Slot order={callFirst ? 3 : 2}>{sections.courier}</Slot>
            {!callFirst && <Slot order={3}>{sections.followUp}</Slot>}
            <Slot order={11}>{sections.accounting}</Slot>
            <Slot order={11}>{sections.ownFields}</Slot>
            <Slot order={12}>{sections.tasks}</Slot>
            <Slot order={12}>{sections.notes}</Slot>
            <Slot order={13}>{sections.returns}</Slot>
          </aside>
        </div>
      ) : (
        <div className="space-y-4">
          {callFirst && sections.followUp}
          {sections.customer}
          {sections.courier}
          {!callFirst && sections.followUp}
          {sections.items}
          {sections.changes}
          {sections.exchanges}
          {sections.payments}
          {sections.delivery}
          {sections.courierCosts}
          {sections.timeline}
          {sections.accounting}
          {sections.ownFields}
          {sections.tasks}
          {sections.notes}
          {sections.returns}
        </div>
      )}

      {dealt && perms.manage ? (
        <NextCallBar done={dealt} variant={variant} onOpenOrder={onOpenOrder} onDismiss={() => {
          hiddenFor.current = orderId;
          setDealt(null);
        }} />
      ) : (
        variant === "page" && <OrderPhoneActionBar order={order} perms={perms} commands={commands} />
      )}
      {commands.dialogs}
      <ModifyOrderDialog order={order} open={dialog === "modify"} onClose={() => setDialog(null)} />
      <ItemReturnDialog order={order} open={dialog === "return"} onClose={() => setDialog(null)} />
      <PriceAdjustDialog order={order} detail={detail} open={dialog === "price"} onClose={() => setDialog(null)} />
    </div>
  );
}

/** Full class names, so Tailwind sees them: a section's place in the phone layout (ignored inside the wide columns). */
const SLOT_ORDER: Record<number, string> = {
  1: "max-lg:order-1", 2: "max-lg:order-2", 3: "max-lg:order-3", 4: "max-lg:order-4", 5: "max-lg:order-5", 6: "max-lg:order-6",
  7: "max-lg:order-7", 8: "max-lg:order-8", 9: "max-lg:order-9", 10: "max-lg:order-10", 11: "max-lg:order-11", 12: "max-lg:order-12",
  13: "max-lg:order-[13]",
};

/** One section of the page layout. A section with nothing to show renders null, and its empty slot is hidden so the grid
 * leaves no double gap. */
function Slot({ order, children }: { order: number; children: ReactNode }) {
  return <div className={`min-w-0 empty:hidden ${SLOT_ORDER[order]}`}>{children}</div>;
}
