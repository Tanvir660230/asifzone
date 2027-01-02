"use client";

import { useShowsOrder } from "@/components/admin/softphone/call-surface";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, PartyPopper, SkipForward } from "lucide-react";
import { CONFIRMATION_OUTCOME_LABELS, ORDER_SOURCE_CHANNEL_LABELS, type ConfirmationOutcome, type Order } from "@clothing-brand/shared";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import { getErrorMessage } from "@/lib/api-client";
import { formatPrice, timeAgo, orderStatusLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import { orderKeys, useOrderPermissions } from "@/components/admin/orders/order-domain";
import { useOrderCommands } from "@/components/admin/orders/use-order-commands";
import { useOrderDetailCommands } from "@/components/admin/orders/detail/use-order-detail-commands";
import { CallPanel } from "@/components/admin/orders/detail/call-panel";
import { CourierRecordSection } from "@/components/admin/orders/courier-record";
import { OrderSourceLine, SourceLogo, prettyTag } from "@/components/admin/orders/order-source";
import { CustomerHistoryButton } from "@/components/admin/softphone/customer-timeline";
import { useSoftphone } from "@/components/admin/softphone/softphone-provider";
import { ModifyOrderDialog } from "@/components/admin/orders/detail/modify-order-dialog";
import { PriceAdjustDialog } from "@/components/admin/orders/detail/price-adjust-dialog";
import { AutoDialCountdown, DoneFlash, FLASH_MS, QUICK_FLASH_MS, QueueFooter, type Flash } from "./calling-parts";
import { forgetRunList, rememberInRun, runList } from "./calling-run";
import { UiText } from "@/components/ui/ui-text";

/** The flash after each outcome: confirmations and cancellations stand out, everything else is a quiet "saved". */
function flashFor(outcome: ConfirmationOutcome | "SCHEDULED", order: Order): Flash {
  if (outcome === "CONFIRMED") return { tone: "success", title: "Confirmed", detail: `${order.orderNumber} · ${order.customerName}` };
  if (outcome === "DECLINED") return { tone: "danger", title: "Cancelled", detail: order.orderNumber };
  if (outcome === "SCHEDULED") return { tone: "neutral", title: "Scheduled", detail: "It comes back on its day" };
  return { tone: "neutral", title: CONFIRMATION_OUTCOME_LABELS[outcome], detail: "Saved — they come back when it's time to call again" };
}

/**
 * Orders waiting for their confirmation call, one at a time. Each customer is claimed for this operator (Take next call:
 * new orders first, then due call-backs, then older and bigger ones), so two people never ring the same customer. Writing down what
 * happened moves straight on to the next; Skip passes one over for this run and lets a colleague take it.
 */
export function OrderQueue({ autoDial, onDone }: { autoDial: boolean; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [orderId, setOrderId] = useState<string | null>(null);
  const [phase, setPhase] = useState<"taking" | "ready" | "empty" | "error">("taking");
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<Flash | null>(null);
  // Skips outlive leaving calling mode (calling-run.ts): coming back carries on after them.
  const skipped = useRef<string[]>(runList("skippedOrders"));
  const [skippedCount, setSkippedCount] = useState(skipped.current.length);
  const current = useRef<string | null>(null);
  current.current = orderId;
  // The "done" moment's timer: cleared when calling mode closes, so it never claims a customer nobody will call.
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The next customer is asked for while the "done" moment shows, so they are on screen the instant it ends.
  const ahead = useRef<ReturnType<typeof adminOrdersApi.takeNextConfirmation> | null>(null);

  const take = useCallback(async (asked?: ReturnType<typeof adminOrdersApi.takeNextConfirmation>) => {
    // The card goes at once: nothing on screen can be tapped for a customer who is already passed over.
    setOrderId(null);
    setPhase("taking");
    try {
      const { next } = await (asked ?? adminOrdersApi.takeNextConfirmation(skipped.current));
      setOrderId(next?.orderId ?? null);
      setPhase(next ? "ready" : "empty");
    } catch (err) {
      setError(getErrorMessage(err, "Couldn't take the next call"));
      setPhase("error");
    }
    void queryClient.invalidateQueries({ queryKey: orderKeys.stats });
  }, [queryClient]);

  useEffect(() => {
    void take();
    // Leaving calling mode lets go of a customer taken but not called, so a colleague can ring them.
    return () => {
      if (flashTimer.current) clearTimeout(flashTimer.current);
      // Asked for ahead but never shown: let go of that customer too.
      void ahead.current?.then((r) => (r.next ? adminOrdersApi.releaseConfirmation(r.next.orderId) : undefined)).catch(() => undefined);
      if (current.current) void adminOrdersApi.releaseConfirmation(current.current).catch(() => undefined);
    };
  }, [take]);

  const recorded = (outcome: ConfirmationOutcome | "SCHEDULED", order: Order) => {
    setFlash(flashFor(outcome, order));
    onDone();
    const asked = adminOrdersApi.takeNextConfirmation(skipped.current);
    asked.catch(() => undefined);
    ahead.current = asked;
    flashTimer.current = setTimeout(
      () => {
        flashTimer.current = null;
        ahead.current = null;
        setFlash(null);
        void take(asked);
      },
      // A confirmation or a cancellation is worth a look; "no answer" and the like only need a blink.
      outcome === "CONFIRMED" || outcome === "DECLINED" ? FLASH_MS : QUICK_FLASH_MS,
    );
  };

  const skip = () => {
    if (!orderId) return;
    skipped.current = [...skipped.current, orderId];
    rememberInRun("skippedOrders", orderId);
    setSkippedCount(skipped.current.length);
    void take();
  };

  if (phase === "error") return <ErrorState description={error ?? undefined} onRetry={() => void take()} />;
  if (phase === "empty") {
    return (
      <EmptyState
        icon={PartyPopper}
        title={skippedCount ? "Everyone else is called" : "Nobody is waiting for a call"}
        description={skippedCount ? `You skipped ${skippedCount}. Call them now, or leave them for a colleague.` : "New orders and call-backs show up here when they're due."}
        action={
          skippedCount ? (
            <Button
              variant="outline"
              onClick={() => {
                skipped.current = [];
                forgetRunList("skippedOrders");
                setSkippedCount(0);
                void take();
              }}
            >
              Call the skipped ones
            </Button>
          ) : undefined
        }
      />
    );
  }
  if (!orderId && !flash) return <CardSkeleton />;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {orderId && <OrderCallCard key={orderId} orderId={orderId} autoDial={autoDial && !flash} onRecorded={recorded} onSkip={skip} busy={phase === "taking"} />}
      {flash && <DoneFlash flash={flash} />}
    </div>
  );
}

function OrderCallCard({
  orderId,
  autoDial,
  onRecorded,
  onSkip,
  busy,
}: {
  orderId: string;
  autoDial: boolean;
  onRecorded: (outcome: ConfirmationOutcome | "SCHEDULED", order: Order) => void;
  onSkip: () => void;
  busy: boolean;
}) {
  // The customer's order is the card on screen: a call about it may shrink to its slim bar on a phone.
  useShowsOrder(orderId);
  const perms = useOrderPermissions();
  const commands = useOrderCommands();
  const detail = useOrderDetailCommands(orderId);
  const { data, error, refetch } = useQuery({ queryKey: orderKeys.detail(orderId), queryFn: () => adminOrdersApi.getOrder(orderId) });
  const [dialog, setDialog] = useState<"modify" | "price" | null>(null);
  // Written down here: the order leaving Pending is this operator's own doing, not a colleague's.
  const [recordedHere, setRecordedHere] = useState(false);
  const softphone = useSoftphone();
  const phoneNow = data?.order.customerPhone;
  const nameNow = data?.order.customerName;
  // Keyboard on a computer: S passes this customer over, C rings them. What happened on the call is always a click —
  // a stray key must never confirm or count a call.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || busy) return;
      if ((e.target as HTMLElement | null)?.closest?.("input,textarea,select,[contenteditable='true']")) return;
      if (document.querySelectorAll("[aria-modal='true']").length > 1) return;
      const key = e.key.toLowerCase();
      if (key === "s") {
        e.preventDefault();
        onSkip();
      } else if (key === "c" && phoneNow && softphone && softphone.line.state === "ready" && !softphone.busy) {
        e.preventDefault();
        softphone.call(phoneNow, { name: nameNow ?? undefined, orderId });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (error) return <ErrorState description="This order couldn't be loaded." onRetry={() => void refetch()} />;
  if (!data) return <CardSkeleton />;
  const { order } = data;
  const stillPending = order.status === "PENDING" && !order.deletedAt;

  return (
    <>
      <main className="ui-slide-from-right min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-2">
        {/* Phones: who, then the call (thumb reach, no scrolling), then the courier record. Wide screens: who and the
            courier record on the left, the call on the right. */}
        <div className="grid max-w-5xl grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
          {/* contents on phones (each section takes its own place), one column on wide screens. */}
          <div className="contents lg:block lg:space-y-4">
          <section aria-label="Customer">
            <div className="rounded-2xl bg-surface p-4 shadow-sm ring-1 ring-line-subtle sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate text-xl font-semibold tracking-tight text-fg">{order.customerName}</h2>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-base tabular-nums text-fg">
                    {order.customerPhone}
                    <CustomerHistoryButton phone={order.customerPhone} name={order.customerName} />
                  </p>
                  <p className="mt-1 text-sm text-fg-muted">
                    {order.orderNumber} · ordered {timeAgo(order.createdAt)}
                  </p>
                </div>
                <p className="shrink-0 text-right text-xl font-semibold tabular-nums text-fg">{formatPrice(order.total)}</p>
              </div>
              {/* Phones: where the order came from is one line, so what to read back stays on the first screen. */}
              {order.source && (
                <>
                  <p className="mt-2 flex min-w-0 items-center gap-1.5 text-sm text-fg-muted lg:hidden" data-testid="calling-source-line">
                    <SourceLogo channel={order.source.channel} size={16} className="shrink-0" />
                    <span className="truncate">
                      {ORDER_SOURCE_CHANNEL_LABELS[order.source.channel]}
                      {order.source.paid ? " ad" : ""}
                      {order.source.campaign ? ` · ${prettyTag(order.source.campaign)}` : ""}
                    </span>
                  </p>
                  <div className="mt-2 text-sm max-lg:hidden">
                    <OrderSourceLine source={order.source} />
                  </div>
                </>
              )}
              {order.notes && <p className="mt-3 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning-fg">“{order.notes}”</p>}
            </div>
          </section>

          {!order.deletedAt && (
            <section aria-label="Courier record" className="max-lg:order-last">
              <CourierRecordSection
                order={order}
                canCheck={perms.manage && perms.courierConfigured}
                canAskAdvance={perms.recordPayment}
                onCheck={() => commands.checkDeliveryScore([order], true)}
                checking={commands.pending.scoreOrderId === order.id}
              />
            </section>
          )}
          </div>

          <section aria-label="The call" className="space-y-3">
            {stillPending ? (
              <AutoDialCountdown enabled={autoDial} dialKey={order.id} phone={order.customerPhone} name={order.customerName} orderId={order.id} />
            ) : recordedHere ? null : (
              <p role="status" className="rounded-xl bg-info-soft px-3.5 py-2.5 text-sm text-info-fg">
                Someone already handled this order — it&apos;s {orderStatusLabel(order.status).toLowerCase()} now.
              </p>
            )}
            <CallPanel
              order={order}
              perms={perms}
              commands={commands}
              compact
              onChangeOrder={() => setDialog("modify")}
              onAdjustPrice={() => setDialog("price")}
              onRecorded={(outcome) => {
                setRecordedHere(true);
                onRecorded(outcome, order);
              }}
            />
          </section>
        </div>
      </main>

      <QueueFooter>
        <Button variant="outline" className="min-h-[44px] flex-1 sm:flex-none" onClick={onSkip} disabled={busy} data-testid="calling-skip">
          <SkipForward size={16} aria-hidden="true" /> {stillPending ? "Skip" : "Next"}
          <kbd className="ml-1 rounded border border-line-subtle px-1.5 text-xs font-normal text-fg-muted max-lg:hidden" aria-hidden="true">S</kbd>
        </Button>
        <Link href={`/admin/orders/${order.id}`} target="_blank" className={cn(buttonVariants({ variant: "ghost" }), "min-h-[44px] flex-1 sm:flex-none")}>
          <ExternalLink size={15} aria-hidden="true" /> <UiText>Full order</UiText>
        </Link>
      </QueueFooter>

      {commands.dialogs}
      <ModifyOrderDialog order={order} open={dialog === "modify"} onClose={() => setDialog(null)} />
      <PriceAdjustDialog order={order} detail={detail} open={dialog === "price"} onClose={() => setDialog(null)} />
    </>
  );
}

export function CardSkeleton() {
  return (
    <div className="w-full max-w-5xl space-y-4 px-4 pt-2" aria-busy="true" aria-label="Loading the next customer">
      <div className="h-32 rounded-2xl ui-skeleton" />
      <div className="h-24 rounded-2xl ui-skeleton" />
      <div className="h-56 rounded-2xl ui-skeleton" />
    </div>
  );
}
