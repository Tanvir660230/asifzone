"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, BadgePercent, CalendarClock, Check, ChevronDown, PenLine, Phone, PhoneCall, PhoneOff, UserRound, X } from "lucide-react";
import {
  BROWSER_CALL_NOTE,
  CALLBACK_OUTCOMES,
  CONFIRMATION_ESCALATION_LABELS,
  CONFIRMATION_OUTCOME_LABELS,
  UNREACHED_OUTCOMES,
  addDays,
  businessDate,
  businessDayStartUtc,
  formatVariantLabel,
  customerDetailsEditBlocker,
  orderModificationBlocker,
  pickedCancelReason,
  priceAdjustmentBlocker,
  type ConfirmationOutcome,
  type Order,
  type OrderConfirmationState,
} from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { useCurrentAdmin } from "@/hooks/use-current-admin";
import { getErrorMessage } from "@/lib/api-client";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import { listAdmins } from "@/lib/auth";
import { toDatetimeLocalValue } from "@/lib/datetime-local";
import { formatPrice, formatStoreDateTime } from "@/lib/format";
import { getStoreConfig } from "@/lib/store-config";
import { cn } from "@/lib/utils";
import { invalidateOrderQueries, orderKeys, type OrderPermissions } from "../order-domain";
import type { OrderCommands } from "../use-order-commands";
import { DetailSection } from "./detail-section";
import { ScheduleSheet } from "./schedule-sheet";
import { CallAddress, CallAddressForm } from "./call-address";
import { CallLink } from "@/components/admin/softphone/call-link";
import { OrderCallLog } from "@/components/admin/softphone/order-call-log";
import { CustomerHistoryButton } from "@/components/admin/softphone/customer-timeline";
import { CancelReasonChips } from "@/components/admin/orders/cancel-reason-chips";
import { useStaffReasons } from "@/hooks/use-staff-reasons";
import { useCallEnded } from "@/components/admin/softphone/softphone-provider";

/** Big, thumb-sized outcome buttons in the order an operator reaches for them. */
type OutcomeButton = { outcome: ConfirmationOutcome; icon?: typeof Check; tone?: "primary" | "danger" };
/** In order of use (the first shop, 60 days to 2026-12-17: Confirmed 2,160 · No answer 1,033 · Phone off 256 · Busy 141 ·
 * Declined 25) — these five cover 99% of calls and are always shown. */
const OUTCOME_BUTTONS: OutcomeButton[] = [
  { outcome: "CONFIRMED", icon: Check, tone: "primary" },
  { outcome: "NO_ANSWER", icon: PhoneOff },
  { outcome: "SWITCHED_OFF" },
  { outcome: "BUSY" },
  // One tap away since 2026-12-20: "I'll ask my son and tell you" is a call-back with a time and a reason, not a
  // "No answer" — while it sat behind More it was used 13 times in 60 days.
  { outcome: "CALLBACK_REQUESTED" },
  { outcome: "DECLINED", tone: "danger" },
];
/** Rare (7, 7 and 0 in the same 60 days): behind "More". */
const MORE_OUTCOMES: OutcomeButton[] = [{ outcome: "WILL_CONFIRM_LATER" }, { outcome: "WRONG_NUMBER" }, { outcome: "OTHER" }];
/** Why they asked for a later call — one tap instead of typing during a call. */

function storeMorning(daysAhead: number, hour = 10): Date {
  const { timezone } = getStoreConfig();
  return new Date(businessDayStartUtc(addDays(businessDate(new Date(), timezone), daysAhead), timezone).getTime() + hour * 3_600_000);
}

/** The outcome waiting for a detail (time / note) before it is saved. */
type Draft = { outcome: ConfirmationOutcome; note: string; callbackAt: string };

/**
 * The confirmation call (Order Operations plan, phase 3): call the customer, tap what happened. The order stays PENDING
 * until "Confirmed" (the normal confirmation, with its SMS) or a person cancels; "Will confirm later" only sets a
 * callback. Unanswered calls schedule the next try themselves; a wrong number or the last unanswered call escalates the
 * order to an owner or manager, who decides here. Every call is kept in the history below.
 */
export function CallPanel({
  order,
  perms,
  commands,
  onChangeOrder,
  onAdjustPrice,
  onRecorded,
  compact = false,
}: {
  order: Order;
  perms: OrderPermissions;
  commands: OrderCommands;
  /** The customer wants another size / item on the call: opens Change order. */
  onChangeOrder?: () => void;
  /** A price agreed on the call: opens the price adjustment. */
  onAdjustPrice?: () => void;
  /** A call was written down (or the order scheduled): the order page offers the next customer, calling mode moves on. */
  onRecorded?: (outcome: ConfirmationOutcome | "SCHEDULED") => void;
  /** Calling mode: just the call — no assignment row, browser-call log or customer timeline (the screen shows its own). */
  compact?: boolean;
}) {
  const queryClient = useQueryClient();
  const pending = order.status === "PENDING" && !order.deletedAt;
  const { data: state, isLoading, isError, refetch } = useQuery({
    queryKey: orderKeys.confirmation(order.id),
    queryFn: () => adminOrdersApi.getConfirmation(order.id),
    // A colleague may take or record the call — keep the claim and history current while this is open.
    refetchInterval: pending ? 30_000 : false,
  });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [scheduling, setScheduling] = useState(false);
  /** The address is open for correcting: the outcome buttons wait, so a call is never confirmed over an unsaved one. */
  const [fixingAddress, setFixingAddress] = useState(false);
  const [moreOutcomes, setMoreOutcomes] = useState(false);
  useEffect(() => {
    setDraft(null);
    setFixingAddress(false);
  }, [order.id]);
  const { data: me } = useCurrentAdmin();
  const onDone = (s: OrderConfirmationState) => {
    queryClient.setQueryData(orderKeys.confirmation(order.id), s);
    invalidateOrderQueries(queryClient, order.id);
    setDraft(null);
  };
  const onError = (err: unknown) => {
    toast.error(getErrorMessage(err, "Couldn't save the call"));
    void refetch();
  };
  const record = useMutation({
    mutationFn: (input: { outcome: ConfirmationOutcome; note?: string; callbackAt?: string; redial?: boolean }) => adminOrdersApi.recordConfirmationAttempt(order.id, input),
    onSuccess: (s, input) => {
      onDone(s);
      onRecorded?.(input.outcome);
      if (input.outcome === "CONFIRMED") toast.success(`${order.orderNumber} confirmed`);
      else if (input.outcome === "DECLINED") toast.success(`${order.orderNumber} cancelled — ${input.note}`);
      else if (s.escalatedAt) toast.warning(`${order.orderNumber} escalated — an owner or manager decides next`);
      // The store's rule (Settings › Operations): the last unanswered call cancelled it.
      else if (s.policy.cancelUnreached && UNREACHED_OUTCOMES.includes(input.outcome) && s.unreached >= s.limit) toast.warning(`${order.orderNumber} cancelled — not reached after ${s.unreached} calls`);
      else toast.success(s.callbackAt ? `Saved — call again ${formatStoreDateTime(s.callbackAt)}` : "Call saved");
    },
    onError,
  });
  const decide = useMutation({
    mutationFn: (input: Parameters<typeof adminOrdersApi.decideConfirmation>[1]) => adminOrdersApi.decideConfirmation(order.id, input),
    onSuccess: onDone,
    onError,
  });
  const release = useMutation({ mutationFn: () => adminOrdersApi.releaseConfirmation(order.id), onSuccess: onDone, onError });
  // Undo a callback set by mistake: the order goes back to Call now (the call itself stays in the history).
  const clearCallback = useMutation({
    mutationFn: () => adminOrdersApi.clearOrderHold(order.id),
    onSuccess: () => {
      invalidateOrderQueries(queryClient, order.id);
      void refetch();
    },
    onError,
  });

  // A browser call that nobody answered (or that was busy) is written down by itself — the operator only taps what was
  // said on calls that got through. Never confirms or cancels on its own.
  const autoRecordable = pending && perms.manage && Boolean(state) && !(state?.escalatedAt || state?.staleEscalated);
  useCallEnded((e) => {
    if (e.orderId !== order.id || e.direction !== "out" || !autoRecordable || record.isPending) return;
    if (e.result === "NO_ANSWER" || e.result === "BUSY") record.mutate({ outcome: e.result, note: BROWSER_CALL_NOTE, redial: e.redial });
  });

  if (!pending && !(state && state.attempts.length > 0)) return null;

  function choose(outcome: ConfirmationOutcome) {
    if (outcome === "CONFIRMED") return record.mutate({ outcome });
    if (UNREACHED_OUTCOMES.includes(outcome) || outcome === "WRONG_NUMBER") return record.mutate({ outcome });
    setDraft({ outcome, note: "", callbackAt: CALLBACK_OUTCOMES.includes(outcome) ? toDatetimeLocalValue(storeMorning(1).toISOString()) : "" });
  }

  const escalated = Boolean(state && (state.escalatedAt || state.staleEscalated));
  // Only a colleague's live claim locks the outcome buttons — never the operator's own ("Take next call" claims the order
  // for whoever took it; the server refuses only another operator's claim too).
  const claimedByOther = state?.claimedBy && !draft && state.claimedBy.id !== me?.admin.id ? state.claimedBy : null;
  const busy = record.isPending || decide.isPending;

  return (
    // scroll-mt: "Call & confirm" scrolls here; the heading must land below the sticky toolbar.
    <DetailSection title="Confirmation call" icon={PhoneCall} testId="order-call-panel" className="scroll-mt-20">
      {isLoading ? (
        <div className="h-24 rounded-lg ui-skeleton" aria-hidden="true" />
      ) : isError || !state ? (
        <p className="text-sm text-danger-fg">
          Couldn&apos;t load the calls.{" "}
          <button type="button" className="underline" onClick={() => void refetch()}>
            Try again
          </button>
        </p>
      ) : (
        <div className="space-y-3">
          <CallSummary state={state} pending={pending} onClear={perms.manage && !escalated ? () => clearCallback.mutate() : undefined} clearing={clearCallback.isPending} />

          {pending && claimedByOther && (
            <p role="status" className="flex items-center gap-2 rounded-lg bg-info-soft px-3 py-2 text-sm text-info-fg">
              <UserRound size={14} aria-hidden="true" /> {claimedByOther.name} is on this call
              {state.claimExpiresAt ? ` until ${formatStoreDateTime(state.claimExpiresAt)}` : ""}.
            </p>
          )}

          {/* Escalated: the person deciding often calls once more first — the number stays one tap away. */}
          {pending && escalated && perms.manage && (
            <CallLink
              phone={order.customerPhone}
              name={order.customerName}
              orderId={order.id}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-line-strong px-4 text-base font-semibold text-fg transition-colors hover:bg-accent/[0.04]"
            >
              <Phone size={18} aria-hidden="true" /> Call {order.customerPhone}
            </CallLink>
          )}

          {pending && escalated && (
            <EscalationBox state={state} perms={perms} busy={busy} onDecide={(input) => decide.mutate(input)} onCancel={() => commands.requestStatusChange([order], "CANCELLED")} />
          )}

          {pending && perms.manage && !escalated && (
            <>
              <CallLink
                phone={order.customerPhone}
                name={order.customerName}
                orderId={order.id}
                className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-accent px-4 text-base font-semibold text-accent-fg transition-opacity hover:opacity-90"
              >
                <Phone size={18} aria-hidden="true" /> Call {order.customerPhone}
              </CallLink>
              <ReadBack
                order={order}
                fixingAddress={fixingAddress}
                onFixAddress={customerDetailsEditBlocker(order) ? undefined : setFixingAddress}
                onChangeOrder={onChangeOrder && !orderModificationBlocker(order, "ADMIN") ? onChangeOrder : undefined}
                onAdjustPrice={onAdjustPrice && perms.adjustPrice && !priceAdjustmentBlocker(order, Number(order.payment?.paid ?? 0)) ? onAdjustPrice : undefined}
              />
              {draft ? (
                <DraftForm draft={draft} setDraft={setDraft} busy={busy} onNoAnswer={state.limit - state.unreached > 1 ? () => record.mutate({ outcome: "NO_ANSWER" }) : undefined} onSave={() => record.mutate({ outcome: draft.outcome, note: draft.note.trim() || undefined, callbackAt: draft.callbackAt ? new Date(draft.callbackAt).toISOString() : undefined })} />
              ) : (
                // Two columns on the order page: the panel sits in a ~360px side column there, where three overflowed.
                // Calling mode (compact) has the full width: three columns, and on a phone the buttons stay pinned to the
                // bottom of the screen while the read-back scrolls behind them — no scrolling to say what happened.
                <div
                  className={cn(fixingAddress ? "hidden" : "grid gap-2", compact ? "grid-cols-3 max-lg:sticky max-lg:bottom-0 max-lg:z-raised max-lg:-mx-4 max-lg:border-t max-lg:border-line-subtle max-lg:bg-surface max-lg:px-4 max-lg:py-2.5" : "grid-cols-2")}
                  role="group"
                  aria-label="What happened on the call?"
                >
                  {[...OUTCOME_BUTTONS, ...(moreOutcomes ? MORE_OUTCOMES : [])].filter((b) => b.outcome !== "DECLINED" || perms.cancel).map(({ outcome, icon: Icon, tone }) => (
                    <Button
                      key={outcome}
                      variant={tone === "primary" ? "primary" : "outline"}
                      className={cn("min-h-[44px] justify-center", compact && "px-1.5", tone === "danger" && "text-danger-fg", outcome === "CONFIRMED" && (compact ? "col-span-3" : "col-span-2"))}
                      disabled={busy || Boolean(claimedByOther)}
                      loading={record.isPending && record.variables?.outcome === outcome}
                      onClick={() => choose(outcome)}
                      data-outcome={outcome}
                    >
                      {Icon && !(compact && outcome !== "CONFIRMED") && <Icon size={15} aria-hidden="true" />} {compact && outcome === "CALLBACK_REQUESTED" ? "Call later" : CONFIRMATION_OUTCOME_LABELS[outcome]}
                    </Button>
                  ))}
                  {!moreOutcomes && (
                    <Button variant="ghost" className={cn("justify-center text-fg-muted", compact ? "min-h-[44px] px-1.5" : "col-span-2 min-h-[40px]")} onClick={() => setMoreOutcomes(true)} aria-expanded={false} data-outcome="MORE">
                      More <ChevronDown size={15} aria-hidden="true" />
                    </Button>
                  )}
                  {/* The customer wants it on a later day: schedule it (it comes back on its send morning). */}
                  {moreOutcomes && !order.holdUntil && (
                    <Button variant="outline" className={cn("min-h-[44px] justify-center", compact ? "col-span-3" : "col-span-2")} disabled={busy || Boolean(claimedByOther)} onClick={() => setScheduling(true)} data-outcome="SCHEDULE">
                      <CalendarClock size={15} aria-hidden="true" /> Wants it on a later day
                    </Button>
                  )}
                </div>
              )}
              {scheduling && (
                <ScheduleSheet
                  order={order}
                  perms={perms}
                  onClose={() => setScheduling(false)}
                  onDone={() => onRecorded?.("SCHEDULED")}
                />
              )}
              {state.claimedBy && !claimedByOther && !compact && (
                <button type="button" className="text-xs text-fg-muted underline-offset-2 hover:underline" onClick={() => release.mutate()}>
                  Not calling now — let someone else take it
                </button>
              )}
            </>
          )}

          {pending && perms.manage && !compact && <AssignRow state={state} disabled={busy} onAssign={(assigneeId) => decide.mutate({ action: "assign", assigneeId })} />}

          <AttemptHistory state={state} />
          {!compact && <OrderCallLog orderId={order.id} />}
          {!compact && <CustomerHistoryButton phone={order.customerPhone} name={order.customerName} />}
        </div>
      )}
    </DetailSection>
  );
}

/**
 * What to read back to the customer before they say yes — each item with its size, what they pay at the door, and where
 * it goes — with the two changes customers ask for most on the call (another size, a better price) one tap away, so the
 * operator never leaves the call to find them.
 */
function ReadBack({
  order,
  fixingAddress,
  onFixAddress,
  onChangeOrder,
  onAdjustPrice,
}: {
  order: Order;
  fixingAddress: boolean;
  onFixAddress?: (open: boolean) => void;
  onChangeOrder?: () => void;
  onAdjustPrice?: () => void;
}) {
  const atDoor = order.paymentMethod === "COD" && order.payment ? Number(order.payment.codToCollect) : null;
  return (
    <div className="ui-inset bg-surface-muted p-3" data-testid="call-readback">
      <p className="text-xs font-semibold text-fg-muted">Read back to the customer</p>
      <ul className="mt-1.5 space-y-1 text-sm">
        {order.items.map((item) => {
          const variant = formatVariantLabel(item.sizeSnapshot, item.colorSnapshot, " / ");
          return (
            <li key={item.id} className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 text-fg">
                {item.productNameSnapshot}
                {variant && <span className="font-semibold"> · {variant}</span>}
              </span>
              <span className="shrink-0 tabular-nums text-fg-muted">× {item.quantity}</span>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 flex items-baseline justify-between gap-3 border-t border-line-subtle pt-2 text-sm">
        <span className="text-fg-muted">{atDoor !== null ? "Pays at the door" : "Order total"}</span>
        <span className="text-base font-semibold tabular-nums text-fg">{formatPrice(atDoor ?? order.total)}</span>
      </p>
      {fixingAddress && onFixAddress ? <CallAddressForm order={order} onClose={() => onFixAddress(false)} /> : <CallAddress order={order} onFix={onFixAddress ? () => onFixAddress(true) : undefined} />}
      {!fixingAddress && (onChangeOrder || onAdjustPrice) && (
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          {onChangeOrder && (
            <Button variant="outline" size="sm" className="min-h-[40px] px-2" onClick={onChangeOrder} data-testid="call-change-order">
              <PenLine size={14} className="shrink-0" aria-hidden="true" /> Change size
            </Button>
          )}
          {onAdjustPrice && (
            <Button variant="outline" size="sm" className="min-h-[40px] px-2" onClick={onAdjustPrice} data-testid="call-adjust-price">
              <BadgePercent size={14} className="shrink-0" aria-hidden="true" /> Adjust price
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function CallSummary({ state, pending, onClear, clearing }: { state: OrderConfirmationState; pending: boolean; onClear?: () => void; clearing?: boolean }) {
  const due = state.callbackAt ? new Date(state.callbackAt) <= new Date() : false;
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
      <span className="text-fg">
        {state.attempts.length === 0 ? "Not called yet" : `${state.attempts.length} call${state.attempts.length === 1 ? "" : "s"}`}
        <span className="text-fg-muted"> · {state.unreached} of {state.limit} unanswered</span>
        {pending && state.policy.cancelUnreached && state.limit - state.unreached === 1 && <span className="font-medium text-warning-fg"> · one more cancels the order</span>}
      </span>
      {pending && state.callbackAt && (
        <span className={cn("tabular-nums", due ? "font-medium text-warning-fg" : "text-fg-muted")} data-testid="call-callback">
          {due ? "Call now — due " : "Next call "}
          {formatStoreDateTime(state.callbackAt)}
          {onClear && (
            <button type="button" className="ml-2 text-xs text-fg-muted underline-offset-2 hover:underline disabled:opacity-50" disabled={clearing} onClick={onClear}>
              Clear callback
            </button>
          )}
        </span>
      )}
    </div>
  );
}

function DraftForm({ draft, setDraft, busy, onSave, onNoAnswer }: { draft: Draft; setDraft: (d: Draft | null) => void; busy: boolean; onSave: () => void; onNoAnswer?: () => void }) {
  const needsTime = CALLBACK_OUTCOMES.includes(draft.outcome);
  // Declined = the order is cancelled (the normal cancel transition, stock released there) — the reason is required.
  const needsNote = draft.outcome === "OTHER" || draft.outcome === "DECLINED";
  const declined = draft.outcome === "DECLINED";
  const cancelReasons = useStaffReasons("cancel");
  const callbackNotes = useStaffReasons("callback").map((r) => r.label);
  // Somebody who never picked up is not a refusal: "No answer" keeps the order and calls again (not after the last try).
  const notReached = declined && pickedCancelReason(draft.note, cancelReasons)?.meaning === "no_answer";
  const picks = [
    { label: "+30 min", at: () => new Date(Date.now() + 1_800_000) },
    { label: "+1 h", at: () => new Date(Date.now() + 3_600_000) },
    { label: "+2 h", at: () => new Date(Date.now() + 2 * 3_600_000) },
    { label: "+3 h", at: () => new Date(Date.now() + 3 * 3_600_000) },
    { label: "+6 h", at: () => new Date(Date.now() + 6 * 3_600_000) },
    { label: "Tomorrow 10:00", at: () => storeMorning(1) },
    { label: "Tomorrow 18:00", at: () => storeMorning(1, 18) },
  ];
  const ready = (!needsTime || draft.callbackAt) && (!needsNote || draft.note.trim().length >= 3);
  return (
    <div className="ui-inset space-y-2.5 bg-surface-muted p-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-fg">{declined ? "Why is it cancelled?" : CONFIRMATION_OUTCOME_LABELS[draft.outcome]}</p>
        <button type="button" aria-label="Back to outcomes" className="flex h-8 w-8 items-center justify-center rounded-full text-fg-muted hover:bg-accent/[0.05]" onClick={() => setDraft(null)}>
          <X size={16} />
        </button>
      </div>
      <div className={draft.outcome === "DECLINED" ? "hidden" : undefined}>
        {draft.outcome !== "DECLINED" && <p className="mb-1.5 text-xs font-medium text-fg-muted">{needsTime ? "When to call back" : "Call back (optional)"}</p>}
        <div className="mb-2 flex flex-wrap gap-1.5">
          {picks.map((p) => (
            <Button key={p.label} type="button" variant="outline" size="sm" onClick={() => setDraft({ ...draft, callbackAt: toDatetimeLocalValue(p.at().toISOString()) })}>
              {p.label}
            </Button>
          ))}
        </div>
        <Input type="datetime-local" aria-label="Callback time" value={draft.callbackAt} onChange={(e) => setDraft({ ...draft, callbackAt: e.target.value })} />
      </div>
      {needsTime && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Why later?">
          {callbackNotes.map((n) => (
            <Button key={n} type="button" variant={draft.note === n ? "secondary" : "outline"} size="sm" aria-pressed={draft.note === n} onClick={() => setDraft({ ...draft, note: draft.note === n ? "" : n })}>
              {n}
            </Button>
          ))}
        </div>
      )}
      {declined && <CancelReasonChips note={draft.note} onChange={(note) => setDraft({ ...draft, note })} />}
      {notReached && onNoAnswer && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-warning-fg" role="status">
          <span>This cancels the order. &ldquo;No answer&rdquo; keeps it and calls again.</span>
          <Button type="button" variant="outline" size="sm" className="max-sm:min-h-[44px]" disabled={busy} onClick={onNoAnswer}>
            Save as No answer
          </Button>
        </div>
      )}
      <Textarea
        aria-label="Call note"
        rows={2}
        placeholder={draft.outcome === "DECLINED" ? "More detail, or another reason" : needsNote ? "What happened? (required)" : "Note (optional) — e.g. asked to call after 6 pm"}
        value={draft.note}
        maxLength={500}
        onChange={(e) => setDraft({ ...draft, note: e.target.value })}
      />
      <Button className="min-h-[44px] w-full" variant={draft.outcome === "DECLINED" ? "destructive" : "primary"} disabled={!ready || busy} loading={busy} onClick={onSave}>
        {draft.outcome === "DECLINED" ? "Cancel the order" : "Save call"}
      </Button>
    </div>
  );
}

function EscalationBox({
  state,
  perms,
  busy,
  onDecide,
  onCancel,
}: {
  state: OrderConfirmationState;
  perms: OrderPermissions;
  busy: boolean;
  onDecide: (input: { action: "retry"; reason: string } | { action: "phone_fixed"; reason: string }) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  const why = state.escalationReason ? CONFIRMATION_ESCALATION_LABELS[state.escalationReason] : CONFIRMATION_ESCALATION_LABELS.STALE;
  return (
    <div className="space-y-2.5 rounded-xl border border-warning-line bg-warning-soft p-3" data-testid="call-escalated">
      <p className="flex items-start gap-2 text-sm text-warning-fg">
        <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          <span className="font-medium">Escalated — {why.toLowerCase()}.</span> Automatic callbacks have stopped. Nothing is cancelled unless a person
          decides to.
        </span>
      </p>
      {perms.escalations ? (
        <>
          <Input aria-label="Reason for the decision" placeholder="Reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy || reason.trim().length < 3} onClick={() => onDecide({ action: "retry", reason: reason.trim() })}>
              One more try
            </Button>
            <Button size="sm" variant="outline" disabled={busy || reason.trim().length < 3} onClick={() => onDecide({ action: "phone_fixed", reason: reason.trim() })}>
              Phone fixed
            </Button>
            {perms.cancel && (
              <Button size="sm" variant="outline" className="text-danger-fg" disabled={busy} onClick={onCancel}>
                Cancel order…
              </Button>
            )}
          </div>
          <p className="text-xs text-warning-fg/80">To fix the number, edit the customer&apos;s phone above — the unanswered count starts again.</p>
        </>
      ) : (
        <p className="text-xs text-warning-fg">An owner or manager decides: one more try, a corrected phone, or cancelling with a reason.</p>
      )}
    </div>
  );
}

function AssignRow({ state, disabled, onAssign }: { state: OrderConfirmationState; disabled: boolean; onAssign: (id: string | null) => void }) {
  // The admin list is owner-only (users.manage): others see who it is assigned to, not the picker.
  const { data, isSuccess } = useQuery({ queryKey: ["admin-accounts"], queryFn: listAdmins, staleTime: 5 * 60_000, retry: false });
  const callers = (data?.admins ?? []).filter((a) => a.isActive);
  if (!isSuccess) return state.assignee ? <p className="text-xs text-fg-muted">Assigned to {state.assignee.name}</p> : null;
  return (
    <label className="flex items-center gap-2 text-xs text-fg-muted">
      Assigned to
      <Select
        className="h-8 w-auto py-0 text-xs"
        value={state.assignee?.id ?? ""}
        disabled={disabled}
        onChange={(e) => onAssign(e.target.value || null)}
      >
        <option value="">Anyone</option>
        {callers.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </Select>
    </label>
  );
}

function AttemptHistory({ state }: { state: OrderConfirmationState }) {
  if (state.attempts.length === 0) return null;
  return (
    <ol className="space-y-1.5 border-t border-line-subtle pt-2.5" aria-label="Call history">
      {state.attempts.map((a) => (
        <li key={a.id} className="text-xs" data-testid="call-attempt">
          <span className={cn("font-medium", a.outcome === "CONFIRMED" ? "text-success-fg" : a.outcome === "DECLINED" || a.outcome === "WRONG_NUMBER" ? "text-danger-fg" : "text-fg")}>
            {CONFIRMATION_OUTCOME_LABELS[a.outcome]}
          </span>
          <span className="text-fg-subtle">
            {" "}
            · {formatStoreDateTime(a.createdAt)}
            {a.admin ? ` · ${a.admin.name}` : ""}
            {a.callbackAt ? ` · call back ${formatStoreDateTime(a.callbackAt)}` : ""}
          </span>
          {a.note && <span className="block text-fg-muted">{a.note}</span>}
        </li>
      ))}
    </ol>
  );
}
