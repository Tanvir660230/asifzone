"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, History, MessageSquareWarning, PackageOpen, RefreshCw, Undo2, Wallet } from "lucide-react";
import { COURIER_COD_CHANGE_REASONS, COURIER_COD_CHANGE_REASON_LABELS, type CourierCodChangeReason, type Order } from "@clothing-brand/shared";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { describeApiError } from "@/lib/api-client";
import { getParcelHistory, requestCodChange, requestCourierReturn, returnStatusLabel, steadfastPanelUrl } from "@/lib/api/admin-courier";
import { formatPrice, formatStoreDateTime, timeAgo } from "@/lib/format";
import { orderKeys } from "../order-domain";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

/**
 * Courier bridge on the order page (docs/COURIER_BRIDGE.md): what Steadfast told us about this parcel that needs a person
 * (the rider's cancel request, the return's progress), the asks the site can make (a new COD, a return request) and the
 * parcel's full history. Anything only the panel can do opens the panel on this parcel.
 */
const OPEN = ["CONFIRMED", "PROCESSING", "PACKED", "SHIPPED", "ON_HOLD"];

export function SteadfastBridge({ order, canManage }: { order: Order; canManage: boolean }) {
  const [form, setForm] = useState<"cod" | "return" | null>(null);
  const panel = steadfastPanelUrl(order.courierConsignmentId);
  const cancelOpen = Boolean(order.courierCancelRequestAt) && order.courierCancelVerify !== 3 && OPEN.includes(order.status);
  const returnLine = !order.receivedBackAt ? returnStatusLabel(order.courierReturnStatus) : null;
  const canChangeCod = canManage && order.paymentMethod === "COD" && OPEN.includes(order.status);
  const canAskReturn = canManage && (order.status === "DELIVERED" || order.status === "PARTIALLY_DELIVERED");

  return (
    <div className="space-y-3" data-testid="steadfast-bridge">
      {cancelOpen && (
        <div className="rounded-xl border border-warning-line bg-warning-soft p-3 text-sm text-warning-fg" data-testid="courier-cancel-request" role="status">
          <p className="flex items-center gap-1.5 font-semibold">
            <MessageSquareWarning size={15} aria-hidden="true" /> <UiText>The courier asked to cancel this parcel</UiText>
          </p>
          {order.courierCancelNote && <p className="mt-1 break-words">&ldquo;{order.courierCancelNote}&rdquo;</p>}
          <p className="mt-1 text-xs">
            <UiText>{order.courierCancelRequestAt ? `${timeAgo(order.courierCancelRequestAt)} · ` : ""}Call the customer first. To keep the sale, tell Steadfast in the panel; to let it go, approve the
            cancel there.</UiText>
          </p>
        </div>
      )}
      {returnLine && (
        <p className="flex items-center gap-1.5 text-sm text-fg" data-testid="courier-return-status">
          <Undo2 size={14} className="text-fg-muted" aria-hidden="true" />
          {returnLine}
          {order.courierReturnStatusAt && <span className="text-xs text-fg-muted">· {timeAgo(order.courierReturnStatusAt)}</span>}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <a href={panel} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })} data-testid="open-in-steadfast">
          <ExternalLink size={13} aria-hidden="true" /> <UiText>Open in Steadfast</UiText>
        </a>
        {canChangeCod && (
          <Button variant={form === "cod" ? "secondary" : "outline"} size="sm" onClick={() => setForm(form === "cod" ? null : "cod")} aria-expanded={form === "cod"}>
            <Wallet size={13} aria-hidden="true" /> Change COD
          </Button>
        )}
        {canAskReturn && (
          <Button variant={form === "return" ? "secondary" : "outline"} size="sm" onClick={() => setForm(form === "return" ? null : "return")} aria-expanded={form === "return"}>
            <PackageOpen size={13} aria-hidden="true" /> Ask Steadfast to bring it back
          </Button>
        )}
      </div>
      {form === "cod" && <CodChangeForm order={order} panel={panel} onDone={() => setForm(null)} />}
      {form === "return" && <ReturnRequestForm order={order} onDone={() => setForm(null)} />}
      <ParcelHistory orderId={order.id} />
    </div>
  );
}

function useRefreshOrder(orderId: string) {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: orderKeys.detail(orderId) }), qc.invalidateQueries({ queryKey: orderKeys.list }), qc.invalidateQueries({ queryKey: ["courier-desk"] })]);
}

function CodChangeForm({ order, panel, onDone }: { order: Order; panel: string; onDone: () => void }) {
  const current = Number(order.courierCodNow ?? order.courierCodBooked ?? order.payment?.codToCollect ?? order.total);
  const [amount, setAmount] = useState(String(current));
  const [reason, setReason] = useState<CourierCodChangeReason>("PRICE_AGREED");
  const [note, setNote] = useState("");
  const refresh = useRefreshOrder(order.id);
  const value = Number(amount);
  const valid = amount.trim() !== "" && Number.isFinite(value) && value >= 0 && Math.abs(value - current) >= 0.005 && (reason !== "OTHER" || note.trim().length > 0);
  const save = useMutation({
    mutationFn: () => requestCodChange(order.id, { amount: value, reason, note: note.trim() || null }),
    onSuccess: async () => {
      await navigator.clipboard?.writeText(String(value)).catch(() => undefined);
      window.open(panel, "_blank", "noopener");
      toast.success(`Saved. ${value} is copied — paste it as the COD in the Steadfast panel. This clears by itself once Steadfast shows it.`);
      await refresh();
      onDone();
    },
    onError: (err) => toast.error(describeApiError(err, "Couldn't save the COD change")),
  });
  return (
    <form
      className="ui-inset space-y-3 p-3.5"
      data-testid="cod-change-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) save.mutate();
      }}
    >
      <p className="text-xs text-fg-muted">
        <UiText>Steadfast now collects <span className="font-medium text-fg tabular-nums">{formatPrice(current)}</span>. Steadfast has no way to change it from here:
        save the new amount, then paste it in the panel (it opens for you). The order stays open until Steadfast shows the new COD; what is
        collected is booked when the parcel is delivered.</UiText>
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[10rem_1fr]">
        <Field htmlFor={`cod-${order.id}`} label="New COD" required>
          <Input id={`cod-${order.id}`} inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} className="tabular-nums" />
        </Field>
        <Field htmlFor={`cod-reason-${order.id}`} label="Why">
          <Select id={`cod-reason-${order.id}`} value={reason} onChange={(e) => setReason(e.target.value as CourierCodChangeReason)}>
            {COURIER_COD_CHANGE_REASONS.map((r) => (
              <option key={r} value={r}>
                {COURIER_COD_CHANGE_REASON_LABELS[r]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field htmlFor={`cod-note-${order.id}`} label="Note" required={reason === "OTHER"}>
        <Input id={`cod-note-${order.id}`} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="What the customer said (optional)" />
      </Field>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={!valid} loading={save.isPending}>
          Save and open Steadfast
        </Button>
      </div>
    </form>
  );
}

function ReturnRequestForm({ order, onDone }: { order: Order; onDone: () => void }) {
  const say = useUiWords();
  const [reason, setReason] = useState("");
  const refresh = useRefreshOrder(order.id);
  const send = useMutation({
    mutationFn: () => requestCourierReturn(order.id, reason.trim()),
    onSuccess: async (r) => {
      toast.success(r.requestId ? fill(say("Steadfast has the return request (#{request}). A rider brings it back."), { request: r.requestId }) : "Steadfast has the return request. A rider brings it back.");
      await refresh();
      onDone();
    },
    onError: (err) => toast.error(describeApiError(err, "Steadfast didn't take the return request")),
  });
  return (
    <form
      className="ui-inset space-y-3 p-3.5"
      data-testid="return-request-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (reason.trim().length >= 3) send.mutate();
      }}
    >
      <p className="text-xs text-fg-muted"><UiText>Steadfast sends a rider to bring this delivered parcel back (an exchange, a wrong size). Their return charge applies.</UiText></p>
      <Field htmlFor={`rr-${order.id}`} label="Why it comes back" required>
        <Textarea id={`rr-${order.id}`} rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Size exchange — XL to XXL" />
      </Field>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={reason.trim().length < 3} loading={send.isPending}>
          Send to Steadfast
        </Button>
      </div>
    </form>
  );
}

/** Every step Steadfast recorded for the parcel — loaded when opened (one courier call, kept 5 minutes). */
function ParcelHistory({ orderId }: { orderId: string }) {
  const say = useUiWords();
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState(0);
  const q = useQuery({
    queryKey: ["parcel-history", orderId, fresh],
    queryFn: ({ signal }) => getParcelHistory(orderId, { fresh: fresh > 0, signal }),
    enabled: open,
    staleTime: 5 * 60_000,
  });
  return (
    <details className="ui-inset group px-3.5 py-2.5" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)} data-testid="parcel-history">
      <summary className="flex cursor-pointer select-none items-center gap-1.5 text-sm font-medium text-fg">
        <History size={14} className="text-fg-muted" aria-hidden="true" /> <UiText>Parcel history from Steadfast</UiText>
      </summary>
      <div className="mt-3">
        {q.isLoading ? (
          <div className="space-y-2" aria-busy="true" aria-label={say("Loading the parcel history")}>
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-4 animate-pulse rounded bg-accent/[0.06]" style={{ width: `${80 - i * 15}%` }} />
            ))}
          </div>
        ) : q.isError ? (
          <div className="flex flex-wrap items-center gap-2 text-sm text-danger-fg">
            {describeApiError(q.error, "Steadfast didn't answer.")}
            <Button variant="outline" size="sm" onClick={() => void q.refetch()}>
              Try again
            </Button>
          </div>
        ) : !q.data?.steps.length ? (
          <p className="text-sm text-fg-muted"><UiText>Steadfast has no steps for this parcel yet.</UiText></p>
        ) : (
          <>
            <ol className="relative space-y-3 border-l border-line-subtle pl-4">
              {q.data.steps
                .slice()
                .reverse()
                .map((s, i) => (
                  <li key={`${s.at}-${i}`} className="relative">
                    <span className={`absolute -left-[1.3rem] top-1.5 h-2 w-2 rounded-full ${i === 0 ? "bg-accent" : "bg-line"}`} aria-hidden="true" />
                    <p className="break-words text-sm text-fg">{s.text}</p>
                    <p className="text-xs text-fg-muted">
                      <UiText>{s.at ? formatStoreDateTime(s.at) : "time not given"}
                      {s.by ? ` · ${s.by}` : ""}</UiText>
                    </p>
                  </li>
                ))}
            </ol>
            <div className="mt-3 flex items-center justify-between gap-2 text-xs text-fg-muted">
              <span><UiText>Checked {timeAgo(q.data.fetchedAt)}</UiText></span>
              <Button variant="ghost" size="sm" loading={q.isFetching} onClick={() => setFresh((n) => n + 1)}>
                <RefreshCw size={12} aria-hidden="true" /> Check again
              </Button>
            </div>
          </>
        )}
      </div>
    </details>
  );
}
