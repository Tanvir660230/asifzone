"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import {
  CHECKOUT_LEAD_OUTCOME_LABELS,
  addDays,
  businessDate,
  businessDayStartUtc,
  leadDeliveryRisk,
  type CheckoutLeadDto,
  type CheckoutLeadReason,
  type RecordCheckoutLeadActionInput,
  type StaffReason,
} from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { useStaffReasons } from "@/hooks/use-staff-reasons";
import { toast } from "@/components/ui/toast";
import * as leadsApi from "@/lib/api/checkout-leads";
import { getErrorMessage } from "@/lib/api-client";
import { formatStoreDateTime } from "@/lib/format";
import { getStoreConfig } from "@/lib/store-config";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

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

const RISK_STYLE = {
  good: "bg-success-100 text-success-fg",
  mixed: "bg-warning-100 text-warning-fg",
  risky: "bg-danger-soft text-danger-fg",
  new: "bg-accent/[0.05] text-fg-muted",
} as const;

/** Steadfast's delivery check for this phone: the same score an order gets. Not checked yet → a button (it is also run in
 * the background every 10 minutes). */
export function LeadDeliveryCheck({ lead, canCheck }: { lead: CheckoutLeadDto; canCheck: boolean }) {
  const queryClient = useQueryClient();
  const check = useMutation({
    mutationFn: () => leadsApi.checkLeadDeliveryScore(lead.id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: leadKeys.all }),
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't check with the courier")),
  });
  const score = lead.deliveryScore;
  const risk = leadDeliveryRisk(score);
  if (!score || !risk) {
    return canCheck ? (
      <Button variant="outline" size="sm" loading={check.isPending} onClick={() => check.mutate()}>
        <ShieldCheck size={14} aria-hidden="true" /> Check delivery
      </Button>
    ) : (
      <span className="text-xs text-fg-muted"><UiText>Delivery not checked yet</UiText></span>
    );
  }
  const label = risk === "new" ? "New to courier — no parcels yet" : `Delivered ${Math.round(score.successRate ?? 0)}% of ${score.volumeRange ?? score.total} parcels`;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span
        className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium tabular-nums", RISK_STYLE[risk])}
        title={score.checkedAt ? `Checked ${formatStoreDateTime(score.checkedAt)}` : undefined}
      >
        <ShieldCheck size={13} aria-hidden="true" />
        <UiText>{label}</UiText>
      </span>
      {score.fraudReports > 0 && (
        <span className="rounded-full bg-danger-soft px-2.5 py-1 text-xs font-medium text-danger-fg">
          {score.fraudReports} fraud report{score.fraudReports === 1 ? "" : "s"}
        </span>
      )}
      {canCheck && (
        <button
          type="button"
          onClick={() => check.mutate()}
          disabled={check.isPending}
          className="min-h-[32px] rounded-md px-1.5 text-xs font-medium text-fg-muted underline-offset-2 hover:text-fg hover:underline disabled:opacity-50"
        >
          {check.isPending ? "Checking…" : "Recheck"}
        </button>
      )}
    </span>
  );
}

/** How this phone's earlier orders in this store ended. */
export function LeadOrderHistory({ lead }: { lead: CheckoutLeadDto }) {
  if (lead.earlierOrders === 0) return <span className="text-xs text-fg-muted"><UiText>First time here</UiText></span>;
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
  const [reason, setReason] = useState<StaffReason | null>(null);
  const [note, setNote] = useState("");
  const [noContact, setNoContact] = useState(false);
  const reasons = useStaffReasons("lead");
  const ready = Boolean(reason) || noContact;
  const input = (): RecordCheckoutLeadActionInput =>
    noContact ? { action: "DO_NOT_CONTACT", note: note.trim() || undefined } : { action: "NOT_INTERESTED", reason: reason!.meaning as CheckoutLeadReason, reasonId: reason!.id, note: note.trim() || undefined };
  const fields = (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Why didn't they order?">
        {reasons.map((r) => (
          <button
            key={r.id}
            type="button"
            aria-pressed={reason?.id === r.id}
            onClick={() => setReason(r)}
            className={cn(
              "min-h-[40px] rounded-full border px-3.5 text-sm",
              reason?.id === r.id ? "border-accent bg-accent text-accent-fg" : "border-line bg-surface text-fg hover:bg-accent/[0.04]",
            )}
          >
            {r.label}
          </button>
        ))}
      </div>
      <Textarea aria-label="Note" rows={2} maxLength={500} placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      <label className="flex min-h-[40px] items-center gap-2 text-sm text-fg">
        <Checkbox checked={noContact} onChange={() => setNoContact((v) => !v)} />
        <UiText>They asked us not to call again</UiText>
      </label>
    </div>
  );
  return { fields, ready, input };
}
