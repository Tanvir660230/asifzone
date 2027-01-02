"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Phone, PhoneMissed } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { getMissedCalls } from "@/lib/api/phone-calls";
import { timeAgo } from "@/lib/format";
import { CustomerHistoryButton } from "./customer-timeline";
import { useCallEnded, useSoftphone } from "./softphone-provider";
import { UiText } from "@/components/ui/ui-text";

export const missedCallsKey = ["phone-calls-missed"] as const;
const POLL_MS = 30_000;

/**
 * Call back: numbers that rang unanswered (up to 30 days) and nobody has called, reached or dismissed since. A call back from
 * here (or anywhere) takes the number off the list. Hidden when there is nothing to return.
 */
export function MissedCallsCard() {
  const softphone = useSoftphone();
  const { data, refetch } = useQuery({
    queryKey: missedCallsKey,
    queryFn: getMissedCalls,
    refetchInterval: POLL_MS,
    staleTime: POLL_MS,
  });
  useCallEnded(() => setTimeout(() => void refetch(), 1200));
  const items = data?.items ?? [];
  if (items.length === 0) return null;

  return (
    <section
      className="mt-3 rounded-xl border border-warning-line bg-warning-soft/60 px-4 py-3"
      aria-labelledby="missed-calls-title"
      data-testid="missed-calls"
    >
      <h2
        id="missed-calls-title"
        className="flex items-center gap-1.5 text-sm font-semibold text-warning-fg"
      >
        <PhoneMissed size={15} aria-hidden="true" /> Call back · {items.length}
      </h2>
      <ul className="mt-2 divide-y divide-warning-100">
        {items.map((m) => (
          <li
            key={m.phone}
            className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2 first:pt-0 last:pb-0"
          >
            <div className="min-w-0 flex-1 basis-48">
              <p className="truncate text-sm font-medium text-fg">
                {m.customerName ?? m.phone}
                {m.rings > 1 && (
                  <span className="font-normal text-fg-muted">
                    {" "}
                    · rang {m.rings} times
                  </span>
                )}
              </p>
              <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-fg-muted">
                {m.customerName && (
                  <span className="tabular-nums">{m.phone}</span>
                )}
                <span><UiText>{timeAgo(m.lastRangAt)}</UiText></span>
                {m.orderId && m.orderNumber && (
                  <Link
                    href={`/admin/orders/${m.orderId}`}
                    className="font-medium text-fg underline-offset-2 hover:underline"
                  >
                    {m.orderNumber}
                  </Link>
                )}
                {m.orderStatus && (
                  <StatusBadge domain="order" value={m.orderStatus} short />
                )}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <CustomerHistoryButton phone={m.phone} name={m.customerName} />
              {softphone ? (
                <Button
                  size="sm"
                  className="min-h-[36px]"
                  disabled={softphone.busy}
                  onClick={() =>
                    softphone.call(m.phone, {
                      name: m.customerName ?? undefined,
                      orderId: m.orderId ?? undefined,
                    })
                  }
                >
                  <Phone size={14} aria-hidden="true" /> Call back
                </Button>
              ) : (
                <a
                  href={`tel:${m.phone}`}
                  className="text-sm font-medium text-accent underline-offset-2 hover:underline"
                >
                  Call back
                </a>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
