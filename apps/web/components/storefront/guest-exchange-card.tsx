"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { createGuestExchangeRequest, getGuestExchangeOptions } from "@/lib/api/return-requests";
import { ApiError } from "@/lib/api-client";
import { RETURN_STATUS_LABEL } from "@/lib/account";
import { cn } from "@/lib/utils";

const REASONS = ["Wrong size", "Wrong colour", "I'd like a different size", "Other"];

const pair = (size: string | null, color: string | null) => [size, color].filter(Boolean).join(" / ");

/**
 * Exchange request on the order page a shopper reaches without an account (Track your order → order number + phone).
 * Shows once the parcel is delivered: pick the item, the size wanted, why. The request goes to the store's review queue;
 * staff call to arrange the swap. Says nothing while it loads or if the lookup fails — the page is the order itself, and
 * this card is an extra on it.
 */
export function GuestExchangeCard({ orderNumber, phone }: { orderNumber: string; phone: string }) {
  const queryClient = useQueryClient();
  const key = ["guest-exchange", orderNumber, phone];
  const { data } = useQuery({ queryKey: key, queryFn: () => getGuestExchangeOptions(orderNumber, phone), retry: false, staleTime: 60_000 });

  const [open, setOpen] = useState(false);
  const [itemId, setItemId] = useState("");
  const [variantId, setVariantId] = useState("");
  const [reason, setReason] = useState(REASONS[0]!);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = useMutation({
    mutationFn: () => createGuestExchangeRequest({ orderNumber, phone, reason, note: note.trim() || null, orderItemId: item!.orderItemId, requestedVariantId: variantId }),
    onSuccess: () => {
      setOpen(false);
      toast.success("Exchange request sent");
      void queryClient.invalidateQueries({ queryKey: key });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : "Could not send the request. Please try again."),
  });

  if (!data || (!data.eligible && !data.request)) return null;

  const item = data.items.find((i) => i.orderItemId === itemId) ?? data.items[0] ?? null;
  const chosen = item?.options.find((o) => o.variantId === variantId) ?? null;
  const request = data.request;

  return (
    <section className="rounded-2xl bg-surface p-4 ring-1 ring-inset ring-line-subtle" aria-labelledby="guest-exchange" data-testid="guest-exchange">
      <h2 id="guest-exchange" className="text-sm font-semibold text-fg">
        {request && !data.eligible ? "Your exchange request" : "Need a different size?"}
      </h2>

      {request && (
        <div className="mt-2 text-sm text-fg-muted" data-testid="guest-exchange-status">
          <p>
            {request.type === "EXCHANGE" ? "Exchange" : "Return"} request: <span className="font-medium text-fg">{RETURN_STATUS_LABEL[request.status] ?? request.status}</span>
          </p>
          {request.type === "EXCHANGE" && request.requestedSizeSnapshot && (
            <p className="mt-0.5">
              {pair(request.originalSizeSnapshot, request.originalColorSnapshot)} → <span className="text-fg">{pair(request.requestedSizeSnapshot, request.requestedColorSnapshot)}</span>
            </p>
          )}
          {request.status === "PENDING" && <p className="mt-1">We&rsquo;ll call {phone} to arrange the swap. Please keep the item unworn, with its tags.</p>}
          {request.status === "REJECTED" && request.adminNote && <p className="mt-1">Note from us: {request.adminNote}</p>}
        </div>
      )}

      {data.eligible && !open && (
        <>
          {!request && <p className="mt-1 text-sm text-fg-muted">Tell us the size you want and we&rsquo;ll call you to arrange the swap.</p>}
          <Button variant="outline" size="lg" className="mt-3 w-full" onClick={() => setOpen(true)}>
            Ask for an exchange
          </Button>
        </>
      )}

      {data.eligible && open && item && (
        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            if (!variantId) return setError("Choose the size you want.");
            submit.mutate();
          }}
        >
          {data.items.length > 1 && (
            <div>
              <Label htmlFor="guest-exchange-item">Item to exchange</Label>
              <Select
                id="guest-exchange-item"
                value={item.orderItemId}
                onChange={(e) => {
                  setItemId(e.target.value);
                  setVariantId("");
                }}
              >
                {data.items.map((i) => (
                  <option key={i.orderItemId} value={i.orderItemId}>
                    {i.name} ({pair(i.size, i.color)})
                  </option>
                ))}
              </Select>
            </div>
          )}
          <fieldset>
            <legend className="text-sm font-medium text-fg">
              Size you want <span className="font-normal text-fg-muted">(you have {pair(item.size, item.color)})</span>
            </legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {item.options.map((o) => {
                const selected = o.variantId === variantId;
                return (
                  <button
                    key={o.variantId}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setVariantId(o.variantId);
                      setError(null);
                    }}
                    className={cn(
                      "ui-tap-h min-w-12 rounded-[var(--chip-radius)] border px-3 text-sm font-medium transition-colors duration-200 ease-smooth",
                      selected ? "border-transparent bg-ink-900 text-cream-50" : "border-ink-200 text-ink-900 hover:border-ink-900",
                    )}
                  >
                    {o.color === item.color ? o.size : pair(o.size, o.color)}
                  </button>
                );
              })}
            </div>
            {chosen && !chosen.inStock && <p className="mt-2 text-xs text-fg-muted">This one isn&rsquo;t on the shelf right now. We&rsquo;ll check and tell you when we call.</p>}
          </fieldset>
          <div>
            <Label htmlFor="guest-exchange-reason">Reason</Label>
            <Select id="guest-exchange-reason" value={reason} onChange={(e) => setReason(e.target.value)}>
              {REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="guest-exchange-note">Anything we should know? (optional)</Label>
            <Textarea id="guest-exchange-note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          {error && (
            <p role="alert" className="text-sm text-danger-600">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="lg" className="flex-1" onClick={() => setOpen(false)} disabled={submit.isPending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="lg" className="flex-1" disabled={submit.isPending}>
              {submit.isPending ? "Sending…" : "Send request"}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
