"use client";

import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, ChevronRight, MapPin, Phone, PlayCircle, Truck } from "lucide-react";
import { ORDER_HOLD_REASON_LABELS, SCHEDULE_BUCKET_LABELS, type ScheduleBucket, type ScheduledOrder } from "@clothing-brand/shared";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { CallLink } from "@/components/admin/softphone/call-link";
import { getErrorMessage } from "@/lib/api-client";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import { formatPriceWhole } from "@/lib/format";
import { cn } from "@/lib/utils";
import { invalidateOrderQueries } from "./order-domain";
import { dayWords } from "./detail/schedule-sheet";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

const BUCKETS: ScheduleBucket[] = ["overdue", "today", "tomorrow", "week", "later"];
const BUCKET_HINT: Partial<Record<ScheduleBucket, string>> = {
  overdue: "The send day has passed — call today",
  today: "Call each customer, then send",
};

/**
 * Orders › Scheduled (owner 2026-12-02): every order waiting for the day its customer wants it, by send day — past the
 * send day, today, tomorrow, this week, later. Each card says when it arrives and when it goes, where, and what; Call
 * rings the customer (browser or phone), Send now / Call now takes it off the schedule. Made for a phone.
 */
export function ScheduledBoard({ canManage }: { canManage: boolean }) {
  const q = useQuery({ queryKey: ["orders-scheduled"], queryFn: adminOrdersApi.listScheduledOrders, refetchInterval: 60_000 });

  if (q.isError) return <ErrorState onRetry={() => void q.refetch()} />;
  if (!q.data) {
    return (
      <div className="mt-4 space-y-2.5">
        <Skeleton className="h-6 w-40 rounded-lg" />
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-28 w-full rounded-2xl" />
      </div>
    );
  }
  if (q.data.orders.length === 0) {
    return (
      <EmptyState
        className="mt-6"
        icon={CalendarClock}
        title="Nothing scheduled"
        description="When a customer wants the order on a later day, tap “Wants it on a later day” on the call — it waits here and comes back on its send day."
      />
    );
  }
  const groups = BUCKETS.map((b) => ({ bucket: b, orders: q.data.orders.filter((o) => o.bucket === b) })).filter((g) => g.orders.length);

  return (
    <div className="mt-4 space-y-7" data-testid="scheduled-board">
      {groups.map(({ bucket, orders }) => (
        <section key={bucket} aria-labelledby={`sched-${bucket}`}>
          <header className="mb-2.5 flex items-baseline gap-2">
            <h2 id={`sched-${bucket}`} className={cn("text-base font-semibold tracking-tight", bucket === "overdue" ? "text-danger-fg" : bucket === "today" ? "text-warning-fg" : "text-fg")}>
              {SCHEDULE_BUCKET_LABELS[bucket]}
            </h2>
            <span className="text-sm tabular-nums text-fg-muted">{orders.length}</span>
            {BUCKET_HINT[bucket] && <span className="ml-auto hidden text-xs text-fg-muted sm:inline">{BUCKET_HINT[bucket]}</span>}
          </header>
          <ul className="grid gap-2.5 lg:grid-cols-2">
            {orders.map((o) => (
              <ScheduledCard key={o.id} order={o} today={q.data.today} canManage={canManage} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function ScheduledCard({ order: o, today, canManage }: { order: ScheduledOrder; today: string; canManage: boolean }) {
  const say = useUiWords();
  const queryClient = useQueryClient();
  const release = useMutation({
    mutationFn: () => adminOrdersApi.endOrderHold(o.id),
    onSuccess: () => {
      invalidateOrderQueries(queryClient, o.id);
      void queryClient.invalidateQueries({ queryKey: ["orders-scheduled"] });
      toast.success(o.status === "CONFIRMED" ? fill(say("{order} is in Ready to book"), { order: o.orderNumber }) : fill(say("{order} is back in Call now"), { order: o.orderNumber }));
    },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't take it off the schedule")),
  });
  const urgent = o.bucket === "overdue" || o.bucket === "today";
  const reason = o.reasonLabel ?? (o.reason ? ORDER_HOLD_REASON_LABELS[o.reason] : null);

  return (
    <li className={cn("overflow-hidden rounded-2xl border bg-surface", urgent ? "border-warning-line" : "border-line-subtle")}>
      <Link href={`/admin/orders/${o.id}`} className="block px-4 pb-3 pt-3.5 transition-colors hover:bg-accent/[0.02]">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-semibold leading-tight text-fg">{o.customerName}</p>
            <p className="mt-0.5 flex min-w-0 gap-1 text-xs text-fg-muted">
              <span className="truncate">{o.orderNumber}</span>
              <span className={cn("shrink-0", o.status === "CONFIRMED" ? "text-success-fg" : "text-fg-muted")}>· <UiText>{o.status === "CONFIRMED" ? "Confirmed" : "Not confirmed"}</UiText></span>
            </p>
          </div>
          <span className="shrink-0 text-base font-semibold tabular-nums text-fg">{formatPriceWhole(o.total)}</span>
          <ChevronRight size={18} className="mt-0.5 shrink-0 text-fg-subtle" aria-hidden="true" />
        </div>
        <p className="mt-2 line-clamp-2 text-sm text-fg">{o.items.join(" · ")}</p>

        <dl className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-accent/[0.035] px-3 py-2">
            <dt className="text-xs text-fg-muted"><UiText>Arrives</UiText></dt>
            <dd className="text-sm font-semibold text-fg">{o.deliverOn ? dayWords(o.deliverOn) : "—"}</dd>
          </div>
          <div className={cn("rounded-xl px-3 py-2", urgent ? "bg-warning-soft" : "bg-accent/[0.035]")}>
            <dt className={cn("flex items-center gap-1 text-xs", urgent ? "text-warning-fg" : "text-fg-muted")}>
              <Truck size={12} aria-hidden="true" /> <UiText>Send</UiText>
            </dt>
            <dd className={cn("text-sm font-semibold", urgent ? "text-warning-fg" : "text-fg")}>
              <UiText>{o.sendDay === today ? "Today" : o.bucket === "overdue" ? `${dayWords(o.sendDay)} · late` : dayWords(o.sendDay)}</UiText>
            </dd>
          </div>
        </dl>

        <p className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
          <span className="inline-flex items-center gap-1">
            <MapPin size={12} aria-hidden="true" /> {o.area}, {o.district}
          </span>
          {reason && <span>{reason}</span>}
          {o.holdCount > 1 && <span className="text-warning-fg"><UiText>Moved {o.holdCount - 1}×</UiText></span>}
          {o.stockReleased && <span className="text-warning-fg"><UiText>Stock back on sale</UiText></span>}
        </p>
        {o.note && <p className="mt-1.5 line-clamp-2 text-xs italic text-fg-muted">“{o.note}”</p>}
      </Link>

      {canManage && (
        <div className="flex items-center gap-2 border-t border-line-subtle px-3 py-2.5">
          <CallLink phone={o.customerPhone} name={o.customerName} orderId={o.id} className={cn(buttonVariants({ variant: urgent ? "primary" : "outline", size: "sm" }), "flex-1")}>
            <Phone size={14} aria-hidden="true" /> <UiText>Call</UiText>
          </CallLink>
          <Button variant="outline" size="sm" className="flex-1" onClick={() => release.mutate()} loading={release.isPending} title={o.status === "CONFIRMED" ? "Take it off the schedule and send it" : "Take it off the schedule and call to confirm"}>
            {!release.isPending && <PlayCircle size={14} aria-hidden="true" />} {o.status === "CONFIRMED" ? "Send now" : "Call now"}
          </Button>
        </div>
      )}
    </li>
  );
}
