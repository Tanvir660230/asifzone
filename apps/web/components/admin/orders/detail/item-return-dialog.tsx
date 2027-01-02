"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ItemReturnPreviewInput, Order, ReturnCompensation } from "@clothing-brand/shared";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { MoneyOutcome } from "@/components/orders/adjustments/money-outcome";
import * as adjustmentsApi from "@/lib/api/admin-order-adjustments";
import { formatPrice, countLabel } from "@/lib/format";
import { idempotencyKeyFor, settleIdempotencyKey } from "@/lib/idempotency";
import { adjustmentErrorOf } from "@/lib/order-adjustment-errors";
import { cn } from "@/lib/utils";
import { invalidateOrderQueries, orderKeys } from "../order-domain";
import { UnitStepper } from "./unit-stepper";
import { UiText } from "@/components/ui/ui-text";

/**
 * Item-level return on a delivered order (docs/ORDER_ADJUSTMENTS.md §8, §11 — "kept 1 of 3"). Staff pick exact units per
 * line; the server values them from the order's own allocated pricing (preview), and the same valuation is recorded on
 * confirm. The original order lines and total are never rewritten. The units go back into stock — or are written off as
 * damaged — when the parcel is received on the order (owner decision M2), never here.
 */
export function ItemReturnDialog({ order, open, onClose }: { order: Order; open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <ItemReturnBody order={order} onClose={onClose} />;
}

function ItemReturnBody({ order, onClose }: { order: Order; onClose: () => void }) {
  const queryClient = useQueryClient();
  // Units already returned (on their way back or back in stock) are no longer the customer's to return.
  const returnableOf = (i: Order["items"][number]) => i.quantity - Math.max(i.restockedQuantity, i.returnedQuantity);
  const lines = order.items.filter((i) => returnableOf(i) > 0);
  const [qty, setQty] = useState<Record<string, { returning: number }>>({});
  const [compensation, setCompensation] = useState<ReturnCompensation>("STORE_CREDIT");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  /** Second step inside this dialog (no stacked confirm dialog — one focus trap at a time). */
  const [confirming, setConfirming] = useState(false);

  const input: ItemReturnPreviewInput = useMemo(
    () => ({
      items: Object.entries(qty).flatMap(([orderItemId, q]) => (q.returning > 0 ? [{ orderItemId, quantity: q.returning, restock: true }] : [])),
    }),
    [qty],
  );
  const deferred = useDeferredValue(input);
  const preview = useQuery({
    queryKey: [...orderKeys.detail(order.id), "return-preview", deferred],
    queryFn: () => adjustmentsApi.previewItemReturn(order.id, deferred),
    enabled: deferred.items.length > 0,
    retry: false,
  });
  const p = deferred.items.length > 0 ? preview.data?.preview : undefined;
  const previewError = preview.error ? adjustmentErrorOf(preview.error, "The return couldn't be valued") : null;

  const scope = `item-return:${order.id}`;
  const record = useMutation({
    mutationFn: () => {
      const body = { ...input, reason: reason.trim(), note: note.trim() || null, compensation };
      return adjustmentsApi.recordItemReturn(order.id, body, idempotencyKeyFor(scope, body));
    },
    onSuccess: ({ returnRequest }) => {
      settleIdempotencyKey(scope);
      invalidateOrderQueries(queryClient, order.id);
      const amt = Number(returnRequest.compensationAmount ?? 0);
      toast.success(
        compensation === "STORE_CREDIT" && amt > 0
          ? `Return recorded — ${formatPrice(amt)} added to the customer's Store Balance`
          : compensation === "REFUND" && amt > 0
            ? `Return recorded — ${formatPrice(amt)} refund owed`
            : "Return recorded",
      );
      onClose();
    },
    onError: (err) => {
      const e = adjustmentErrorOf(err, "The return couldn't be recorded");
      toast.error(e.message);
      if (e.kind === "stale" || e.kind === "not-editable") invalidateOrderQueries(queryClient, order.id);
    },
  });

  const set = (id: string, patch: Partial<{ returning: number }>) => {
    setConfirming(false);
    setQty((cur) => {
      const next = { returning: 0, ...cur[id], ...patch };
      return { ...cur, [id]: next };
    });
  };

  const compAmount = p ? (compensation === "STORE_CREDIT" ? p.compensation.storeCredit : compensation === "REFUND" ? p.compensation.refund : 0) : 0;
  const ready = Boolean(p) && reason.trim().length > 0 && !preview.isFetching && deferred === input;

  const consequence = compensation === "STORE_CREDIT" ? `${formatPrice(compAmount)} goes to the customer's Store Balance.` : compensation === "REFUND" ? `A ${formatPrice(compAmount)} refund is recorded as owed.` : "Nothing is paid back.";

  return (
    <Modal
      open
      onClose={onClose}
      title={`Record a return — ${order.orderNumber}`}
      description="Choose exactly which units came back. Values are what the customer paid for them, after discounts."
      widthClassName="max-w-2xl"
      footer={
        confirming && p ? (
          <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between" role="alert">
            <p className="text-sm text-fg">
              Record {countLabel(p.lines.reduce((n, l) => n + l.quantity, 0), "returned unit")}? {consequence}
            </p>
            <div className="flex shrink-0 justify-end gap-2">
              <Button variant="outline" onClick={() => setConfirming(false)} disabled={record.isPending}>
                Back
              </Button>
              <Button loading={record.isPending} onClick={() => record.mutate()} data-testid="confirm-record-return">
                Yes, record return
              </Button>
            </div>
          </div>
        ) : (
          <>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button disabled={!ready} onClick={() => setConfirming(true)} data-testid="record-return">
              Record return
            </Button>
          </>
        )
      }
    >
      <div className="space-y-4" data-testid="item-return-dialog">
        <ul className="ui-inset divide-y divide-line-subtle">
          {lines.map((item) => {
            const q = qty[item.id] ?? { returning: 0 };
            const returnable = returnableOf(item);
            const valued = p?.lines.find((l) => l.orderItemId === item.id);
            const label = [item.sizeSnapshot, item.colorSnapshot].filter(Boolean).join(" / ");
            return (
              <li key={item.id} className="space-y-2 p-3" data-testid="return-line">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-medium text-fg">
                    {item.productNameSnapshot} <span className="font-normal text-fg-muted">{label}</span>
                  </p>
                  <p className="text-xs text-fg-muted">
                    Ordered {item.quantity} · already returned {item.quantity - returnable} · <span className="font-medium text-fg">returnable {returnable}</span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                  <span className="flex items-center gap-2">
                    Returning <UnitStepper label={`Units of ${item.productNameSnapshot} ${label} returning`} value={q.returning} max={returnable} onChange={(v) => set(item.id, { returning: v })} />
                  </span>
                </div>
                {q.returning > 0 && (
                  <p className="text-xs text-fg-muted">
                    Customer keeps {returnable - q.returning} · back in stock when the parcel is received
                    {valued && <span className="ml-2 font-medium text-fg">Paid value {formatPrice(valued.value)}</span>}
                  </p>
                )}
              </li>
            );
          })}
        </ul>

        {previewError && (
          <Alert variant="danger" title="Can't record this return">
            {previewError.message}
          </Alert>
        )}

        {p && (
          <fieldset className="space-y-2" data-testid="return-compensation">
            <legend className="mb-1 text-xs font-semibold text-fg-muted">What the customer gets back</legend>
            <p className="text-sm text-fg-muted">
              Returned value <span className="font-semibold tabular-nums text-fg">{formatPrice(p.value)}</span>
              {p.returnsEverything && " · every item is back, so the order will be marked Returned"}
            </p>
            {(
              [
                { value: "STORE_CREDIT", label: "Store credit", amount: p.compensation.storeCredit, hint: "Added to the customer's Store Balance for future orders." },
                { value: "REFUND", label: "Refund owed", amount: p.compensation.refund, hint: "Recorded as owed; you pay it out and mark it paid." },
                { value: "NONE", label: "Nothing now", amount: 0, hint: "Only the return is recorded." },
              ] as const
            ).map((o) => (
              <label key={o.value} className={cn("flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm", compensation === o.value ? "border-accent" : "border-line-subtle")}>
                <input type="radio" name="return-compensation" className="mt-1" checked={compensation === o.value} onChange={() => setCompensation(o.value)} />
                <span className="min-w-0 flex-1">
                  <span className="font-medium text-fg"><UiText>{o.label}</UiText></span>
                  {o.value !== "NONE" && <span className="ml-2 tabular-nums text-fg">{formatPrice(o.amount)}</span>}
                  <span className="block text-xs text-fg-muted"><UiText>{o.hint}</UiText></span>
                </span>
              </label>
            ))}
            {compAmount > 0 && <MoneyOutcome kind={compensation === "STORE_CREDIT" ? "credit" : "refund"} amount={compAmount} audience="staff" />}
            {compensation !== "NONE" && compAmount === 0 && (
              <p className="text-xs text-warning-fg">Nothing was received for this order that could be given back, so no money moves.</p>
            )}
          </fieldset>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field htmlFor="return-reason" label="Reason" required>
            <Input id="return-reason" maxLength={200} placeholder="e.g. Didn't fit" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Field htmlFor="return-note" label="Note (optional)">
            <Textarea id="return-note" rows={1} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
      </div>
    </Modal>
  );
}
