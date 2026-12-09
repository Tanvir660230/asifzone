"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Check, ExternalLink } from "lucide-react";
import type { CallerOrderSummary, ConfirmationOutcome } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/api-client";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import { callBackChoices } from "@/lib/admin/caller-order";
import { formatStoreDateTime } from "@/lib/format";
import { getStoreConfig } from "@/lib/store-config";
import { invalidateOrderQueries, orderKeys, useOrderPermissions } from "@/components/admin/orders/order-domain";

/**
 * After a call that got through, while its order still waits for confirmation: what happened, in one tap, right in the
 * call panel. It writes the same confirmation attempt as the order's own Confirmation call section ("Confirmed" is the
 * normal confirmation, with its SMS); anything else — declined, wrong number, a note — stays on the order.
 */
export function CallOutcomeQuick({ order, onSaved }: { order: CallerOrderSummary; onSaved?: () => void }) {
  const perms = useOrderPermissions();
  const queryClient = useQueryClient();
  const [picking, setPicking] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const record = useMutation({
    mutationFn: (input: { outcome: ConfirmationOutcome; callbackAt?: string }) => adminOrdersApi.recordConfirmationAttempt(order.id, input),
    onSuccess: (state, input) => {
      queryClient.setQueryData(orderKeys.confirmation(order.id), state);
      invalidateOrderQueries(queryClient, order.id);
      const text = input.outcome === "CONFIRMED" ? `${order.orderNumber} confirmed` : `Call again ${formatStoreDateTime(state.callbackAt ?? input.callbackAt!)}`;
      setSaved(text);
      setPicking(false);
      toast.success(text);
      onSaved?.();
    },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't save the call")),
  });

  if (!perms.manage) return null;
  if (saved) {
    return (
      <p className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-success-700" role="status">
        <Check size={15} aria-hidden="true" /> {saved}
      </p>
    );
  }

  const choices = picking ? callBackChoices(new Date(), getStoreConfig().timezone) : [];
  return (
    <section className="mt-3 rounded-xl border border-line-subtle p-3" aria-label={`What happened with ${order.orderNumber}`} data-testid="call-outcome">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-fg-muted">
          What happened with <span className="tabular-nums text-fg">{order.orderNumber}</span>?
        </p>
        <Link href={`/admin/orders/${order.id}`} className="inline-flex min-h-[32px] items-center gap-1 text-xs font-medium text-fg-muted hover:text-fg">
          Open <ExternalLink size={12} aria-hidden="true" />
        </Link>
      </div>
      {picking ? (
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Call back when">
          {choices.map((c) => (
            <Button
              key={c.label}
              size="sm"
              variant="outline"
              disabled={record.isPending}
              onClick={() => record.mutate({ outcome: "CALLBACK_REQUESTED", callbackAt: c.at.toISOString() })}
            >
              {c.label}
            </Button>
          ))}
          <Button size="sm" variant="ghost" onClick={() => setPicking(false)}>
            Back
          </Button>
        </div>
      ) : (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Button size="sm" loading={record.isPending} onClick={() => record.mutate({ outcome: "CONFIRMED" })}>
            <Check size={14} aria-hidden="true" /> Confirmed
          </Button>
          <Button size="sm" variant="outline" disabled={record.isPending} onClick={() => setPicking(true)}>
            <CalendarClock size={14} aria-hidden="true" /> Call back later
          </Button>
        </div>
      )}
      {!picking && <p className="mt-2 text-xs text-fg-subtle">Declined or wrong number? Open the order.</p>}
    </section>
  );
}
