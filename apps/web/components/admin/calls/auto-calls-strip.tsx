"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { autoCallSummaryKey, getAutoCallSummary } from "@/lib/api/phone-calls";
import { UiText } from "@/components/ui/ui-text";

/**
 * The automatic confirmation calls' day, under the Calls page's live line. Hidden while they are off; a quiet warning when
 * they are on but can't ring anyone yet (no voice file or API key).
 */
export function AutoCallsStrip() {
  const { data } = useQuery({ queryKey: autoCallSummaryKey, queryFn: getAutoCallSummary, refetchInterval: 60_000, staleTime: 30_000 });
  if (!data?.on) return null;
  if (!data.ready) {
    return (
      <p className="text-xs text-warning-fg" data-testid="auto-calls">
        Automatic calls are on but can&apos;t ring yet — add the voice file and API key in{" "}
        <Link href="/admin/settings?pane=integrations" className="font-medium underline">
          <UiText>Settings › Integrations</UiText>
        </Link>
        .
      </p>
    );
  }
  const t = data.today;
  const items: Array<[string, number, string?]> = [
    ["Called", t.called],
    ["Confirmed", t.confirmed, "text-success-fg"],
    ["Want a call", t.wantsCall, t.wantsCall > 0 ? "text-warning-fg" : undefined],
    ["No answer", t.noAnswer],
    ["No reply", t.noReply],
  ];
  if (t.failed > 0) items.push(["Didn't go through", t.failed, "text-danger-fg"]);
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm" data-testid="auto-calls">
      <span className="text-fg-muted"><UiText>Automatic calls today</UiText></span>
      <dl className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        {items.map(([label, n, tone]) => (
          <div key={label} className="flex items-baseline gap-1.5 whitespace-nowrap">
            <dt className="text-fg-muted"><UiText>{label}</UiText></dt>
            <dd className={`font-semibold tabular-nums ${tone ?? "text-fg"}`}>{n}</dd>
          </div>
        ))}
      </dl>
      <span className="text-xs text-fg-subtle tabular-nums">up to {data.dailyLimit} a day</span>
    </div>
  );
}
