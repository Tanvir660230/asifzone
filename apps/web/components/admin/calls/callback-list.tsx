"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Hand, Phone, PhoneMissed, X } from "lucide-react";
import type { MissedCallEntry } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/ui/status-badge";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api-client";
import { callsLiveKey, claimCallback, dismissCallback, getMissedCalls, releaseCallback } from "@/lib/api/phone-calls";
import { cn } from "@/lib/utils";
import { missedCallsKey } from "@/components/admin/softphone/missed-calls-card";
import { useCallEnded, useSoftphone } from "@/components/admin/softphone/softphone-provider";
import { itemsInShort } from "@/lib/admin/call-items";
import { waitedFor, type SelectedNumber } from "./call-format";
import { UiText } from "@/components/ui/ui-text";

const POLL_MS = 20_000;

/**
 * Call back: every number that rang unanswered and nobody has called or reached since, the longest wait first. Calling
 * back takes the number ("Rina is calling") so nobody else rings the same customer; the take lapses on its own.
 */
export function CallbackList({ meId, selected, onSelect }: { meId: string | undefined; selected: string | null; onSelect: (n: SelectedNumber) => void }) {
  const softphone = useSoftphone();
  const queryClient = useQueryClient();
  const { data, isPending, isError, refetch } = useQuery({ queryKey: missedCallsKey, queryFn: getMissedCalls, refetchInterval: POLL_MS, staleTime: 5_000 });
  useCallEnded(() => setTimeout(() => void refetch(), 1200));

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: missedCallsKey });
    void queryClient.invalidateQueries({ queryKey: callsLiveKey });
  };
  const failed = (e: unknown) => {
    toast.error(e instanceof ApiError ? e.message : "Couldn't update the call-back list");
    refresh();
  };

  const callBack = useMutation({
    mutationFn: async (m: MissedCallEntry) => {
      await claimCallback(m.phone);
      return m;
    },
    onSuccess: (m) => {
      refresh();
      if (softphone) softphone.call(m.phone, { name: m.customerName ?? undefined, orderId: m.orderId ?? undefined });
      else window.location.href = `tel:${m.phone}`;
    },
    onError: failed,
  });
  const letGo = useMutation({ mutationFn: (phone: string) => releaseCallback(phone), onSuccess: refresh, onError: failed });
  const dismiss = useMutation({
    mutationFn: (phone: string) => dismissCallback(phone),
    onSuccess: () => {
      toast.success("Taken off the list. It comes back if they ring again.");
      refresh();
    },
    onError: failed,
  });

  if (isPending) {
    return (
      <div className="space-y-2" aria-busy="true" aria-label="Loading the call-back list">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[72px] w-full rounded-xl" />
        ))}
      </div>
    );
  }
  if (isError) return <ErrorState title="Couldn't load the call-back list" onRetry={() => void refetch()} variant="bordered" />;

  // The longest wait first: these customers have waited the most.
  const items = [...data.items].sort((a, b) => a.firstRangAt.localeCompare(b.firstRangAt));
  if (items.length === 0) {
    return <EmptyState icon={PhoneMissed} title="Nobody is waiting for a call back" description="Missed calls show here until someone calls them back." variant="bordered" testId="callbacks-empty" />;
  }

  return (
    <ul className="divide-y divide-line-subtle overflow-hidden rounded-2xl bg-surface shadow-float ring-1 ring-accent/[0.04]" data-testid="callback-list">
      {items.map((m) => {
        const mine = Boolean(meId) && m.claimedBy?.adminId === meId;
        const taken = Boolean(m.claimedBy) && !mine;
        const busy = (callBack.isPending && callBack.variables?.phone === m.phone) || (dismiss.isPending && dismiss.variables === m.phone);
        const isSelected = selected === m.phone;
        return (
          <li key={m.phone} data-detail-key={m.phone} className={cn("flex items-center gap-x-3 px-4 py-3 transition-colors max-sm:gap-x-2 max-sm:pl-3.5 max-sm:pr-2 group-data-[split]/split:gap-x-1 group-data-[split]/split:pr-2", isSelected && "bg-accent/[0.035]")}>
            <button
              type="button"
              onClick={() => onSelect({ phone: m.phone, name: m.customerName, orderId: m.orderId })}
              aria-pressed={isSelected}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-danger-soft text-danger-fg max-sm:hidden group-data-[split]/split:hidden" aria-hidden="true">
                <PhoneMissed size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-fg">{m.customerName ?? m.phone}</span>
                {m.items.length > 0 && <span className="line-clamp-2 text-sm text-fg">{itemsInShort(m.items)}</span>}
                <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-fg-muted">
                  {/* A dot only between parts: a number with no name opens on "rang 2 times", not "· rang 2 times". */}
                  {[m.customerName ? m.phone : null, m.rings > 1 ? `rang ${m.rings} times` : null, m.orderNumber]
                    .filter(Boolean)
                    .map((part, i) => (
                      <span key={i} className={i === 0 && m.customerName ? "tabular-nums" : undefined}>
                        {i > 0 && "· "}
                        {part}
                      </span>
                    ))}
                  {m.orderStatus && <StatusBadge domain="order" value={m.orderStatus} short />}
                </span>
              </span>
              <span className="shrink-0 text-right text-xs text-fg-muted">
                <span className="block whitespace-nowrap text-sm font-semibold tabular-nums text-warning-fg">{waitedFor(m.firstRangAt)}</span>
                <UiText>waiting</UiText>
              </span>
            </button>
            <div className="flex shrink-0 items-center gap-1.5">
              {taken ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-info-100 px-2.5 py-1 text-xs font-medium text-info-fg" data-testid="callback-taken">
                  <Hand size={12} aria-hidden="true" /> {m.claimedBy!.name.split(" ")[0]} is calling
                </span>
              ) : (
                // A phone or the narrow column beside an open caller: the button is the handset alone, so a caller stays one row.
                <Button size="sm" className="min-h-[36px] max-sm:min-h-[44px] max-sm:w-11 max-sm:px-0 group-data-[split]/split:min-h-[44px] group-data-[split]/split:w-11 group-data-[split]/split:px-0" disabled={softphone?.busy || busy} loading={callBack.isPending && callBack.variables?.phone === m.phone} onClick={() => callBack.mutate(m)}>
                  <Phone size={16} aria-hidden="true" /> <span className="max-sm:sr-only group-data-[split]/split:sr-only"><UiText>Call back</UiText></span>
                </Button>
              )}
              {mine && !softphone?.busy && (
                <Button variant="ghost" size="sm" className="min-h-[36px]" onClick={() => letGo.mutate(m.phone)} disabled={letGo.isPending}>
                  Let go
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9 text-fg-subtle hover:text-fg max-sm:h-11"
                aria-label={`Dismiss ${m.customerName ?? m.phone}`}
                title="Dismiss: no call needed"
                disabled={busy}
                onClick={() => dismiss.mutate(m.phone)}
              >
                <X size={16} />
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
