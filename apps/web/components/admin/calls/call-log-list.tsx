"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { AudioLines, Phone, PhoneIncoming, PhoneMissed, PhoneOff, PhoneOutgoing, SearchX } from "lucide-react";
import { PHONE_CALL_RESULT_LABELS, type PhoneCallLogEntry, type PhoneCallResult } from "@clothing-brand/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { getCallLog, type CallLogFilters } from "@/lib/api/phone-calls";
import { formatStoreDate, formatStoreTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { itemsInShort } from "@/lib/admin/call-items";
import { useCallEnded, useSoftphone } from "@/components/admin/softphone/softphone-provider";
import { talkTime, type SelectedNumber } from "./call-format";
import { UiText } from "@/components/ui/ui-text";

export const callLogKey = (filters: CallLogFilters) => ["phone-calls", "log", filters] as const;

const RESULT_VARIANT: Partial<Record<PhoneCallResult, "success" | "warning" | "danger" | "neutral">> = {
  ANSWERED: "success",
  MISSED: "danger",
  NO_ANSWER: "warning",
  BUSY: "warning",
  FAILED: "danger",
  DECLINED: "neutral",
  CANCELLED: "neutral",
};

function CallGlyph({ call }: { call: PhoneCallLogEntry }) {
  const missed = call.direction === "IN" && call.result === "MISSED";
  const failed = call.result === "FAILED";
  const Icon = missed ? PhoneMissed : failed ? PhoneOff : call.direction === "IN" ? PhoneIncoming : PhoneOutgoing;
  return (
    <span
      className={cn(
        "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
        missed || failed ? "bg-danger-soft text-danger-fg" : call.result === "ANSWERED" ? "bg-success-soft text-success-fg" : "bg-accent/[0.05] text-fg-muted",
      )}
      aria-hidden="true"
    >
      <Icon size={16} />
    </span>
  );
}

/** "14:05" today, "3 Dec · 14:05" before: one day's calls read as times. */
function when(iso: string, today: string) {
  const day = formatStoreDate(iso);
  return day === today ? formatStoreTime(iso) : `${formatStoreDate(iso, { day: "numeric", month: "short" })} · ${formatStoreTime(iso)}`;
}

/** Every call that matches the filters, newest first, 50 at a time. A row opens the number's history beside the list. */
export function CallLogList({ filters, selected, onSelect, searching }: { filters: CallLogFilters; selected: string | null; onSelect: (n: SelectedNumber) => void; searching: boolean }) {
  const query = useInfiniteQuery({
    queryKey: callLogKey(filters),
    queryFn: ({ pageParam }) => getCallLog(filters, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 30_000,
    placeholderData: (prev) => prev,
  });
  const softphone = useSoftphone();
  useCallEnded(() => setTimeout(() => void query.refetch(), 1200));

  if (query.isPending) {
    return (
      <div className="space-y-2" aria-busy="true" aria-label="Loading calls">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-16 w-full rounded-xl" />
        ))}
      </div>
    );
  }
  if (query.isError) return <ErrorState title="Couldn't load the calls" onRetry={() => void query.refetch()} variant="bordered" />;

  const items = query.data.pages.flatMap((p) => p.items);
  if (items.length === 0) {
    return searching ? (
      <EmptyState icon={SearchX} title="No calls match" description="Try another number, name or order, or clear the filters." variant="bordered" testId="calls-empty" />
    ) : (
      <EmptyState icon={PhoneOutgoing} title="No calls yet" description="Calls on the store line show here — made or taken in the admin, or in the IP Call app once its API key is set." variant="bordered" testId="calls-empty" />
    );
  }

  const today = formatStoreDate(new Date());
  return (
    <div>
      <ul className={cn("divide-y divide-line-subtle overflow-hidden rounded-2xl bg-surface shadow-float ring-1 ring-accent/[0.04] transition-opacity", query.isPlaceholderData && "opacity-60")} data-testid="call-log">
        {items.map((c) => {
          const isSelected = selected === c.phone;
          const who = c.direction === "IN" && c.result === "MISSED" ? "Nobody picked up" : c.adminName;
          return (
            <li key={c.id} data-detail-key={c.phone} className={cn("flex items-center gap-1 pr-3 transition-colors hover:bg-accent/[0.025]", isSelected && "bg-accent/[0.035]")}>
              <button
                type="button"
                onClick={() => onSelect({ phone: c.phone, name: c.customerName, orderId: c.orderId })}
                aria-pressed={isSelected}
                className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 text-left outline-none focus-visible:bg-accent/[0.04]"
              >
                <CallGlyph call={c} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-fg">{c.customerName ?? c.phone}</span>
                  {c.items.length > 0 && <span className="line-clamp-2 text-sm text-fg">{itemsInShort(c.items)}</span>}
                  <span className="block truncate text-xs text-fg-muted">
                    {[c.customerName ? c.phone : null, c.orderNumber, who, c.durationSec ? talkTime(c.durationSec) : null].filter(Boolean).join(" · ")}
                    {c.recording && (
                      <span className="ml-1.5 inline-flex items-center gap-0.5 align-middle text-fg-subtle" title="Recorded — open to play">
                        <AudioLines size={12} aria-hidden="true" />
                        <span className="sr-only"><UiText>Recorded</UiText></span>
                      </span>
                    )}
                  </span>
                  {c.note && <span className="mt-0.5 block truncate text-xs text-fg">“{c.note}”</span>}
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span className="whitespace-nowrap text-xs tabular-nums text-fg-muted">{when(c.startedAt, today)}</span>
                  <Badge variant={RESULT_VARIANT[c.result] ?? "neutral"}>{PHONE_CALL_RESULT_LABELS[c.result]}</Badge>
                </span>
              </button>
              {softphone && (
                // The narrow column beside an open caller leaves it out: that number needs the room, and the caller has Call.
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-11 w-11 shrink-0 rounded-full text-success-fg group-data-[split]/split:hidden"
                  disabled={softphone.busy}
                  onClick={() => softphone.call(c.phone, { name: c.customerName ?? undefined, orderId: c.orderId ?? undefined })}
                  aria-label={`Call ${c.customerName ?? c.phone}`}
                  title="Call"
                >
                  <Phone size={18} aria-hidden="true" />
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {query.hasNextPage && (
        <Button variant="outline" size="sm" className="mt-3 w-full" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
          Show older calls
        </Button>
      )}
    </div>
  );
}
