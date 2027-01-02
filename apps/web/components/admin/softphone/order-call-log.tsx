"use client";

import { useQuery } from "@tanstack/react-query";
import { PhoneIncoming, PhoneOutgoing } from "lucide-react";
import { PHONE_CALL_RESULT_LABELS } from "@clothing-brand/shared";
import { listOrderCalls } from "@/lib/api/phone-calls";
import { formatStoreDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useCallEnded } from "./softphone-provider";
import { CallRecording } from "@/components/admin/calls/call-recording";
import { UiText } from "@/components/ui/ui-text";

export const orderCallsKey = (orderId: string) => ["orders", orderId, "phone-calls"] as const;

const duration = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);

/** Calls on this order (who, when, how it went, how long, the recording): made in the admin, or on the line elsewhere
 * (IP Call BD's call log). Hidden until there is one. */
export function OrderCallLog({ orderId }: { orderId: string }) {
  const { data, refetch } = useQuery({ queryKey: orderCallsKey(orderId), queryFn: () => listOrderCalls(orderId), staleTime: 30_000 });
  useCallEnded((e) => {
    if (e.orderId === orderId) setTimeout(() => void refetch(), 800);
  });
  const items = data?.items ?? [];
  if (items.length === 0) return null;
  return (
    <div className="space-y-1.5" data-testid="order-call-log">
      <p className="text-xs font-medium text-fg-muted"><UiText>Calls</UiText></p>
      <ul className="space-y-1">
        {items.map((c) => {
          const Icon = c.direction === "IN" ? PhoneIncoming : PhoneOutgoing;
          return (
            <li key={c.id} className="space-y-1">
              <div className="flex items-center gap-2 text-sm">
                <Icon size={13} className="shrink-0 text-fg-subtle" aria-label={c.direction === "IN" ? "Incoming" : "Outgoing"} />
                <span className={cn("whitespace-nowrap font-medium", c.result === "ANSWERED" ? "text-fg" : "text-fg-muted")}>{PHONE_CALL_RESULT_LABELS[c.result]}</span>
                {c.durationSec ? <span className="whitespace-nowrap tabular-nums text-fg-muted">{duration(c.durationSec)}</span> : null}
                <span className="ml-auto min-w-0 truncate text-right text-xs text-fg-subtle" title={`${c.adminName ?? ""} · ${formatStoreDateTime(c.startedAt)}`}>
                  {c.adminName ?? "—"} · {formatStoreDateTime(c.startedAt)}
                </span>
              </div>
              {c.recording && <CallRecording callId={c.id} />}
            </li>
            );
          })}
        </ul>
      </div>
    );
  }
