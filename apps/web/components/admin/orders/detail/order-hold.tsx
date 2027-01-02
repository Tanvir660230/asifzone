"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, CalendarDays, PlayCircle } from "lucide-react";
import { ORDER_HOLD_REASON_LABELS, businessDate, orderHoldState, placeHoldBlocker, type Order, type OrderHoldReason } from "@clothing-brand/shared";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/api-client";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import { formatStoreDateTime } from "@/lib/format";
import { getStoreConfig } from "@/lib/store-config";
import { invalidateOrderQueries, type OrderPermissions } from "../order-domain";
import { ScheduleSheet, dayWords } from "./schedule-sheet";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

/**
 * Scheduled orders (docs/ORDER_HOLD.md; owner 2026-12-02): the customer wants it on a day. "Schedule" picks that day
 * (schedule-sheet.tsx); the banner on a scheduled order says when it arrives and when it is sent, and lets staff change the
 * date or send it now. A hold placed without a wanted day (older ones) still shows as "On hold until …".
 */

/** The "Schedule" button for the order's action row, or nothing when the order can't be scheduled. */
export function PutOnHoldButton({ order, perms }: { order: Order; perms: OrderPermissions }) {
  const [open, setOpen] = useState(false);
  if (!perms.manage || order.holdUntil) return null;
  // The count limit is shown in the sheet (an owner/manager may go past it); the other blockers hide the button.
  if (placeHoldBlocker(order, { canOverride: true })) return null;
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <CalendarClock size={14} aria-hidden="true" /> Schedule
      </Button>
      {open && <ScheduleSheet order={order} perms={perms} onClose={() => setOpen(false)} />}
    </>
  );
}

/** The banner on a scheduled (held) order: when it arrives and is sent, why, the stock, and Change date / Send now. */
export function OrderHoldBanner({ order, perms }: { order: Order; perms: OrderPermissions }) {
  const say = useUiWords();
  const queryClient = useQueryClient();
  const [changing, setChanging] = useState(false);
  const end = useMutation({
    mutationFn: () => adminOrdersApi.endOrderHold(order.id),
    onSuccess: () => {
      invalidateOrderQueries(queryClient, order.id);
      void queryClient.invalidateQueries({ queryKey: ["orders-scheduled"] });
      toast.success(order.status === "CONFIRMED" ? "Ready to send — it's in Ready to book" : "Back in the call list");
    },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't end the schedule")),
  });
  const state = orderHoldState(order);
  if (state === "none" || order.deletedAt) return null;

  const { timezone } = getStoreConfig();
  const sendDay = businessDate(new Date(order.holdUntil!), timezone);
  const deliverOn = order.holdDeliverOn ? order.holdDeliverOn.slice(0, 10) : null;
  const reason = order.holdReason ? (order.holdReasonLabel ?? ORDER_HOLD_REASON_LABELS[order.holdReason as OrderHoldReason] ?? order.holdReason) : null;
  const due = state === "due";
  const title = deliverOn
    ? due
      ? fill(say("Send today — the customer wants it on {day}"), { day: say(dayWords(deliverOn)) })
      : fill(say("Scheduled — send {day}, arrives {arrives}"), { day: say(dayWords(sendDay)), arrives: say(dayWords(deliverOn)) })
    : due
      ? fill(say("Hold date reached — {day}"), { day: formatStoreDateTime(order.holdUntil!) })
      : fill(say("On hold until {day}"), { day: formatStoreDateTime(order.holdUntil!) });
  const next =
    order.status === "PENDING" ? "Call the customer, then confirm in the call panel (or change the date)." : "Call the customer, then Send now — it moves to Ready to book.";

  return (
    <>
      {/* The buttons sit under the text (not beside it), so on a phone the text keeps the full width. */}
      <Alert variant={due ? "warning" : "info"} title={title}>
        <span data-testid="order-hold-banner">
          {reason && say(reason)}
          {order.holdNote ? ` — ${order.holdNote}` : ""}
          {" · "}
          <UiText>{order.holdStockReleased ? "Stock is back on sale; it is taken back when sent." : "Stock is reserved for this order."}</UiText>
          {due && <> <UiText>{next}</UiText></>}
        </span>
        {perms.manage && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setChanging(true)}>
              <CalendarDays size={14} aria-hidden="true" /> Change date
            </Button>
            <Button variant={due ? "primary" : "outline"} size="sm" onClick={() => end.mutate()} loading={end.isPending}>
              {!end.isPending && <PlayCircle size={14} aria-hidden="true" />} {order.status === "CONFIRMED" ? "Send now" : "Call now"}
            </Button>
          </div>
        )}
      </Alert>
      {changing && <ScheduleSheet order={order} perms={perms} onClose={() => setChanging(false)} />}
    </>
  );
}
