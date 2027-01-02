"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

/**
 * After a call that got through, while its order still waits for confirmation: what happened, in one tap, right in the
 * call panel. It writes the same confirmation attempt as the order's own Confirmation call section ("Confirmed" is the
 * normal confirmation, with its SMS); anything else — declined, wrong number, a note — stays on the order.
 */
export function CallOutcomeQuick({
  order,
  since,
  onSaved,
}: {
  order: CallerOrderSummary;
  /** When the call was answered (ms): an outcome recorded after this belongs to this call. */
  since: number;
  /** The question is answered — close the panel after `delayMs`. */
  onSaved?: (delayMs: number) => void;
}) {
  const t = useUiWords();
  const perms = useOrderPermissions();
  const queryClient = useQueryClient();
  const [picking, setPicking] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const record = useMutation({
    mutationFn: (input: { outcome: ConfirmationOutcome; callbackAt?: string }) => adminOrdersApi.recordConfirmationAttempt(order.id, input),
    onSuccess: (state, input) => {
      queryClient.setQueryData(orderKeys.confirmation(order.id), state);
      invalidateOrderQueries(queryClient, order.id);
      const text = input.outcome === "CONFIRMED" ? fill(t("{order} confirmed"), { order: order.orderNumber }) : fill(t("Call again {when}"), { when: formatStoreDateTime(state.callbackAt ?? input.callbackAt!) });
      setSaved(text);
      setPicking(false);
      toast.success(text);
      onSaved?.(1500);
    },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't save the call")),
  });
  // Staff often record the call on the order itself (its Confirmation call section, open beside the call). Once any
  // outcome is written for this order since the call began, this question is answered: step aside.
  const confirmation = useQuery({
    queryKey: orderKeys.confirmation(order.id),
    queryFn: () => adminOrdersApi.getConfirmation(order.id),
    enabled: perms.manage && !saved,
    refetchInterval: 10_000,
  });
  const answeredElsewhere = !saved && !record.isPending && (confirmation.data?.attempts ?? []).some((a) => new Date(a.createdAt).getTime() >= since);
  useEffect(() => {
    if (answeredElsewhere) onSaved?.(0);
  }, [answeredElsewhere, onSaved]);

  if (!perms.manage || answeredElsewhere) return null;
  if (saved) {
    return (
      <p className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-success-fg" role="status">
        <Check size={15} aria-hidden="true" /> {saved}
      </p>
    );
  }

  const choices = picking ? callBackChoices(new Date(), getStoreConfig().timezone) : [];
  return (
    <section className="ui-inset mt-3 p-3" aria-label={fill(t("What happened with {order}"), { order: order.orderNumber })} data-testid="call-outcome">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-fg-muted">
          <UiText>What happened with <span className="tabular-nums text-fg">{order.orderNumber}</span>?</UiText>
        </p>
        <Link href={`/admin/orders/${order.id}`} className="inline-flex min-h-[32px] items-center gap-1 text-xs font-medium text-fg-muted hover:text-fg">
          <UiText>Open</UiText> <ExternalLink size={12} aria-hidden="true" />
        </Link>
      </div>
      {picking ? (
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={t("Call back when")}>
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
      {!picking && <p className="mt-2 text-xs text-fg-subtle"><UiText>Declined or wrong number? Open the order.</UiText></p>}
    </section>
  );
}
