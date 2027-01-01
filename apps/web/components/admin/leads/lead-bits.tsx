"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  CHECKOUT_LEAD_OUTCOME_LABELS,
  CHECKOUT_LEAD_REASONS,
  CHECKOUT_LEAD_REASON_LABELS,
  addDays,
  businessDate,
  businessDayStartUtc,
  type CheckoutLeadDto,
  type CheckoutLeadReason,
  type RecordCheckoutLeadActionInput,
} from "@clothing-brand/shared";
import { CourierTrustBadge } from "@/components/admin/orders/courier-record";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import * as leadsApi from "@/lib/api/checkout-leads";
import { getErrorMessage } from "@/lib/api-client";
import { formatStoreDateTime } from "@/lib/format";
import { getStoreConfig } from "@/lib/store-config";
import { cn } from "@/lib/utils";

/**
 * Pieces of an incomplete order (checkout lead) shared by the Incomplete list and calling mode: the courier check, the
 * shop's own history with the phone, the "why not" picker, the call-later times and the one mutation that records
 * what happened on a call.
 */

export const leadKeys = {
  all: ["checkout-leads"] as const,
  list: (view: "open" | "closed") => ["checkout-leads", view] as const,
  summary: ["checkout-leads", "summary"] as const,
};

/** Records a call outcome on a lead and refreshes every lead list. `quiet`: calling mode shows its own confirmation. */
export function useLeadAction(leadId: string, opts: { quiet?: boolean; onDone?: (after: CheckoutLeadDto, input: RecordCheckoutLeadActionInput) => void } = {}) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RecordCheckoutLeadActionInput) => leadsApi.recordCheckoutLeadAction(leadId, input),
    onSuccess: ({ lead: after }, input) => {
      void queryClient.invalidateQueries({ queryKey: leadKeys.all });
      if (!opts.quiet) toast.success(after.status === "OPEN" ? leadSavedMessage(after, input) : (CHECKOUT_LEAD_OUTCOME_LABELS[after.outcome!] ?? "Closed"));
      opts.onDone?.(after, input);
    },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't save")),
  });
}

function leadSavedMessage(after: CheckoutLeadDto, input: RecordCheckoutLeadActionInput) {
  if (input.action === "WHATSAPP_SENT") return "WhatsApp noted";
  return `Saved — call again ${formatStoreDateTime(after.nextCallAt)}`;
}

/** Call-later picks in store time, inside calling hours. */
export function callLaterPicks(now = new Date()): Array<{ label: string; at: Date }> {
  const { timezone } = getStoreConfig();
  const morning = (days: number, hour: number) => new Date(businessDayStartUtc(addDays(businessDate(now, timezone), days), timezone).getTime() + hour * 3_600_000);
  return [
    { label: "In 30 minutes", at: new Date(now.getTime() + 1_800_000) },
    { label: "In 1 hour", at: new Date(now.getTime() + 3_600_000) },
    { label: "In 2 hours", at: new Date(now.getTime() + 2 * 3_600_000) },
    { label: "In 3 hours", at: new Date(now.getTime() + 3 * 3_600_000) },
    { label: "In 6 hours", at: new Date(now.getTime() + 6 * 3_600_000) },
    { label: "Tonight 20:00", at: morning(0, 20) },
    { label: "Tomorrow 10:00", at: morning(1, 10) },
    { label: "Tomorrow 18:00", at: morning(1, 18) },
  ].filter((p) => p.at.getTime() > now.getTime());
}

/** The courier record of the lead's phone: the same badge an order of this number shows — every courier's parcels
 * counted, this store's own record with the number weighed in, and the couriers one by one on a tap. Not checked yet → a
 * button (it is also run in the background every 10 minutes). */
export function LeadDeliveryCheck({ lead, canCheck }: { lead: CheckoutLeadDto; canCheck: boolean }) {
  const queryClient = useQueryClient();
  const check = useMutation({
    mutationFn: () => leadsApi.checkLeadDeliveryScore(lead.id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: leadKeys.all }),
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't check with the courier")),
  });
  return (
    <span className="inline-flex items-center" data-testid="lead-courier-record">
      <CourierTrustBadge
        score={lead.courierScore}
        history={{ delivered: lead.history.delivered, refused: lead.history.returned }}
        onCheck={canCheck ? () => check.mutate() : undefined}
        checking={check.isPending}
      />
    </span>
  );
}

/** How this phone's earlier orders in this store ended. */
export function LeadOrderHistory({ lead }: { lead: CheckoutLeadDto }) {
  if (lead.earlierOrders === 0) return <span className="text-xs text-fg-muted">First time here</span>;
  const h = lead.history;
  const parts: Array<{ text: string; bad?: boolean }> = [];
  if (h.delivered) parts.push({ text: `${h.delivered} delivered` });
  if (h.returned) parts.push({ text: `${h.returned} returned`, bad: true });
  if (h.cancelled) parts.push({ text: `${h.cancelled} cancelled`, bad: true });
  if (h.open) parts.push({ text: `${h.open} in progress` });
  return (
    <span className="text-xs tabular-nums text-fg-muted">
      Here: {lead.earlierOrders} order{lead.earlierOrders === 1 ? "" : "s"} —{" "}
      {parts.map((p, i) => (
        <span key={p.text}>
          {i > 0 && " · "}
          <span className={cn(p.bad && "font-medium text-danger-fg")}>{p.text}</span>
        </span>
      ))}
    </span>
  );
}

/** Why they didn't order — the reason chips, a note and "don't call again". The parent renders the frame (a modal on the
 * list, inline in calling mode) and the save button, which `useNotInterested` drives. */
export function useNotInterested() {
  const [reason, setReason] = useState<CheckoutLeadReason | null>(null);
  const [note, setNote] = useState("");
  const [noContact, setNoContact] = useState(false);
  const ready = Boolean(reason) || noContact;
  const input = (): RecordCheckoutLeadActionInput =>
    noContact ? { action: "DO_NOT_CONTACT", note: note.trim() || undefined } : { action: "NOT_INTERESTED", reason: reason!, note: note.trim() || undefined };
  const fields = (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Why didn't they order?">
        {CHECKOUT_LEAD_REASONS.map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={reason === r}
            onClick={() => setReason(r)}
            className={cn(
              "min-h-[40px] rounded-full border px-3.5 text-sm",
              reason === r ? "border-accent bg-accent text-accent-fg" : "border-line bg-surface text-fg hover:bg-accent/[0.04]",
            )}
          >
            {CHECKOUT_LEAD_REASON_LABELS[r]}
          </button>
        ))}
      </div>
      <Textarea aria-label="Note" rows={2} maxLength={500} placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      <label className="flex min-h-[40px] items-center gap-2 text-sm text-fg">
        <Checkbox checked={noContact} onChange={() => setNoContact((v) => !v)} />
        They asked us not to call again
      </label>
    </div>
  );
  return { fields, ready, input };
}
