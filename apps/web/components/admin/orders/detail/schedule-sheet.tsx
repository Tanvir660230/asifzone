"use client";

import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, Truck } from "lucide-react";
import {
  ORDER_HOLD_MAX_DAYS,
  SCHEDULE_SEND_HOUR,
  businessDate,
  businessDayStartUtc,
  holdAdvancePaid,
  holdKeepsStock,
  isInsideDhaka,
  placeHoldBlocker,
  scheduleLeadDays,
  scheduleSendDay,
  shiftDay,
  type Order,
  type OrderHoldReason,
} from "@clothing-brand/shared";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { useStaffReasons } from "@/hooks/use-staff-reasons";
import { getErrorMessage } from "@/lib/api-client";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import { getStoreConfig } from "@/lib/store-config";
import { cn } from "@/lib/utils";
import { invalidateOrderQueries, type OrderPermissions } from "../order-domain";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

/** "Sat, 14 Dec" for a "YYYY-MM-DD" day. */
export function dayWords(day: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }): string {
  return new Intl.DateTimeFormat("en-GB", { ...opts, timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
}

function weekday(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

/** Quick picks for the day the customer wants it: tomorrow, the coming Friday, the 5th (payday), a week on. */
function quickDays(today: string): Array<{ label: string; day: string }> {
  const friday = (() => {
    const ahead = (5 - weekday(today) + 7) % 7 || 7;
    return shiftDay(today, ahead);
  })();
  const payday = (() => {
    const [y, m, d] = today.split("-").map(Number) as [number, number, number];
    const target = d < 5 ? new Date(Date.UTC(y, m - 1, 5)) : new Date(Date.UTC(y, m, 5));
    return target.toISOString().slice(0, 10);
  })();
  const picks = [
    { label: "Tomorrow", day: shiftDay(today, 1) },
    { label: "Friday", day: friday },
    { label: "Payday (5th)", day: payday },
    { label: "In a week", day: shiftDay(today, 7) },
  ];
  return picks.filter((p, i) => picks.findIndex((q) => q.day === p.day) === i);
}

/**
 * Schedule an order (owner 2026-12-02): the customer wants it on a day. Pick that day; the sheet shows when it arrives
 * and when it will be sent (the day less the delivery time — inside Dhaka 1, outside 2), and what happens to the stock
 * meanwhile. On its send morning the order comes back to be called and sent. The server works out the same dates.
 */
export function ScheduleSheet({ order, perms, onClose, onDone }: { order: Order; perms: OrderPermissions; onClose: () => void; onDone?: () => void }) {
  const say = useUiWords();
  const queryClient = useQueryClient();
  const { timezone } = getStoreConfig();
  const today = businessDate(new Date(), timezone);
  const picks = useMemo(() => quickDays(today), [today]);
  const [deliverOn, setDeliverOn] = useState("");
  // The reasons offered (the date is the point; the reason is for the record). A scheduled order starts on the one it has.
  const reasons = useStaffReasons("hold");
  const [pickedId, setPickedId] = useState<string | null>(null);
  const current = order.holdUntil ? reasons.find((r) => (order.holdReasonLabel ? r.label === order.holdReasonLabel : r.id === order.holdReason)) : undefined;
  const picked = reasons.find((r) => r.id === pickedId) ?? current ?? reasons.find((r) => r.id === "ON_A_DATE") ?? reasons[0]!;
  const isOther = picked.id === "OTHER";
  const [note, setNote] = useState("");

  const maxDay = shiftDay(today, ORDER_HOLD_MAX_DAYS);
  const dateProblem = !deliverOn ? null : deliverOn < today ? "Pick a day from today on" : deliverOn > maxDay ? `At most ${ORDER_HOLD_MAX_DAYS} days ahead` : null;
  const inside = isInsideDhaka(order.shippingDistrict);
  const sendDay = deliverOn && !dateProblem ? scheduleSendDay(deliverOn, order.shippingDistrict, today) : null;
  const sendMorning = sendDay ? new Date(Math.max(businessDayStartUtc(sendDay, timezone).getTime() + SCHEDULE_SEND_HOUR * 3_600_000, Date.now() + 60_000)) : null;
  const advance = order.payment ? holdAdvancePaid(order.payment.netPaid, Number(order.shippingFee)) : false;
  // Rescheduling: stock already back on sale stays so; otherwise the same rule as a new hold (this hold not counted).
  const previousHolds = Math.max(0, (order.holdCount ?? 0) - (order.holdUntil ? 1 : 0));
  const keeps = !sendMorning ? null : order.holdUntil && order.holdStockReleased ? false : holdKeepsStock({ until: sendMorning, now: new Date(), previousHolds, advancePaid: advance });
  // Changing the day isn't another hold, so the hold limit only applies to a new schedule.
  const countBlocker = order.holdUntil ? null : placeHoldBlocker({ ...order, holdUntil: null }, { canOverride: perms.escalations });
  const needsNote = isOther && note.trim().length < 3;

  const schedule = useMutation({
    mutationFn: async () => {
      const reason = picked.meaning as OrderHoldReason;
      const reasonId = picked.id;
      // A scheduled order keeps its hold and moves to the new day (one step on the server; not another hold).
      if (order.holdUntil) return adminOrdersApi.rescheduleOrderHold(order.id, { deliverOn, reason, reasonId, note: note.trim() || undefined });
      return adminOrdersApi.placeOrderHold(order.id, { reason, reasonId, deliverOn, note: note.trim() || undefined });
    },
    onSuccess: () => {
      invalidateOrderQueries(queryClient, order.id);
      void queryClient.invalidateQueries({ queryKey: ["orders-scheduled"] });
      toast.success(sendDay === today ? fill(say("Scheduled — send today, arrives {arrives}"), { arrives: dayWords(deliverOn) }) : fill(say("Scheduled — send {day}, arrives {arrives}"), { day: dayWords(sendDay!), arrives: dayWords(deliverOn) }));
      onDone?.();
      onClose();
    },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't schedule the order")),
  });

  const ready = Boolean(sendDay) && !needsNote && !countBlocker;
  return (
    <Modal
      open
      onClose={onClose}
      title={order.holdUntil ? `Change the date — ${order.orderNumber}` : `Schedule ${order.orderNumber}`}
      description="When does the customer want it? It waits until its send day, then comes back to call and send."
      widthClassName="max-w-lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => schedule.mutate()} disabled={!ready} loading={schedule.isPending}>
            <CalendarCheck size={16} aria-hidden="true" /> Schedule
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {countBlocker && <Alert variant="warning">{countBlocker}</Alert>}

        <fieldset>
          <legend className="mb-2 text-sm font-medium text-fg">The customer wants it on</legend>
          <div className="mb-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {picks.map((p) => (
              <button
                key={p.label}
                type="button"
                aria-pressed={deliverOn === p.day}
                onClick={() => setDeliverOn(p.day)}
                className={cn(
                  "flex min-h-[52px] flex-col items-center justify-center rounded-2xl border px-2 py-1.5 text-center transition-colors",
                  deliverOn === p.day ? "border-accent bg-accent/[0.04]" : "border-line-subtle bg-surface hover:border-line-strong",
                )}
              >
                <span className="text-sm font-semibold text-fg"><UiText>{p.label}</UiText></span>
                <span className="text-xs tabular-nums text-fg-muted">{dayWords(p.day, { day: "numeric", month: "short" })}</span>
              </button>
            ))}
          </div>
          <Input type="date" aria-label="The day the customer wants it" min={today} max={maxDay} value={deliverOn} onChange={(e) => setDeliverOn(e.target.value)} aria-invalid={Boolean(dateProblem)} />
          {dateProblem && <p className="mt-1 text-xs text-danger-fg">{dateProblem}</p>}
        </fieldset>

        {sendDay && (
          <div className="grid grid-cols-2 gap-2" aria-live="polite">
            <div className="rounded-2xl bg-accent/[0.04] px-3.5 py-3">
              <p className="text-xs text-fg-muted">Arrives</p>
              <p className="text-lg font-semibold tracking-tight text-fg">{dayWords(deliverOn)}</p>
            </div>
            <div className={cn("rounded-2xl px-3.5 py-3", sendDay === today ? "bg-warning-soft" : "bg-accent/[0.07]")}>
              <p className={cn("flex items-center gap-1 text-xs", sendDay === today ? "text-warning-fg" : "text-fg-muted")}>
                <Truck size={12} aria-hidden="true" /> Send
              </p>
              <p className={cn("text-lg font-semibold tracking-tight", sendDay === today ? "text-warning-fg" : "text-fg")}>{sendDay === today ? "Today" : dayWords(sendDay)}</p>
            </div>
            <p className="col-span-2 text-xs text-fg-muted">
              {inside ? "Inside Dhaka" : "Outside Dhaka"} — {scheduleLeadDays(order.shippingDistrict)} day{scheduleLeadDays(order.shippingDistrict) === 1 ? "" : "s"} on the road. It comes back at {SCHEDULE_SEND_HOUR} am on the send day to call and send.
            </p>
          </div>
        )}

        <fieldset>
          <legend className="mb-2 text-sm font-medium text-fg"><UiText>Why</UiText></legend>
          <div className="flex flex-wrap gap-1.5">
            {reasons.map((r) => (
              <button
                key={r.id}
                type="button"
                aria-pressed={picked.id === r.id}
                onClick={() => setPickedId(r.id)}
                className={cn(
                  "min-h-[36px] rounded-full border px-3 text-sm transition-colors",
                  picked.id === r.id ? "border-accent bg-accent text-surface" : "border-line bg-surface text-fg hover:bg-accent/[0.04]",
                )}
              >
                <UiText>{r.label}</UiText>
              </button>
            ))}
          </div>
        </fieldset>

        <Textarea
          aria-label="Note"
          rows={2}
          maxLength={500}
          placeholder={isOther ? "What did the customer say? (required)" : "Note (optional) — e.g. at office until 5 pm"}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />

        {keeps !== null && (
          <Alert variant={keeps ? "info" : "warning"} title={keeps ? "The stock stays reserved" : "The stock goes back on sale meanwhile"}>
            {keeps
              ? advance
                ? "An advance is paid, so the items stay set aside."
                : "It sends within a day, so the items stay set aside."
              : "Other buyers can have these items while it waits. On the send day the order takes them back — if they sold out you'll be asked to add stock or change the order. An advance of the delivery charge keeps them reserved."}
          </Alert>
        )}
      </div>
    </Modal>
  );
}
