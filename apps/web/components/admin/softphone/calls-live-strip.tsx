"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { callsLiveKey, getCallsLive } from "@/lib/api/phone-calls";
import { cn } from "@/lib/utils";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

const POLL_MS = 15_000;

function since(iso: string, now: number) {
  const s = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");
function talk(sec: number) {
  const m = Math.round(sec / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** Call now's live line: today's calls (store day) and who is on a call right now. Hidden until the first browser call. */
export function CallsLiveStrip() {
  const say = useUiWords();
  const { data } = useQuery({ queryKey: callsLiveKey, queryFn: getCallsLive, refetchInterval: POLL_MS, staleTime: POLL_MS });
  const [now, setNow] = useState(() => Date.now());
  const anyone = (data?.onCall.length ?? 0) > 0;
  useEffect(() => {
    if (!anyone) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [anyone]);
  if (!data || (data.today.calls === 0 && !anyone && !data.missedOpen)) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm" data-testid="calls-live">
      <dl className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <div className="flex items-baseline gap-1.5 whitespace-nowrap">
          <dt className="text-fg-muted"><UiText>Today</UiText></dt>
          <dd className="font-semibold tabular-nums text-fg"><UiText>{data.today.calls} calls</UiText></dd>
        </div>
        <div className="flex items-baseline gap-1.5 whitespace-nowrap">
          <dt className="text-fg-muted"><UiText>Picked up</UiText></dt>
          <dd className="font-semibold tabular-nums text-fg">{pct(data.today.answered, data.today.calls)}</dd>
        </div>
        <div className="hidden items-baseline gap-1.5 whitespace-nowrap sm:flex">
          <dt className="text-fg-muted"><UiText>Talk</UiText></dt>
          <dd className="font-semibold tabular-nums text-fg">{talk(data.today.talkSec)}</dd>
        </div>
        {data.missedOpen > 0 && (
          <div className="flex items-baseline gap-1.5 whitespace-nowrap">
            <dt className="text-fg-muted"><UiText>To call back</UiText></dt>
            <dd className="font-semibold tabular-nums text-warning-fg">{data.missedOpen}</dd>
          </div>
        )}
      </dl>
      {anyone && (
        <ul className="flex flex-wrap gap-1.5" aria-label={say("On a call now")}>
          {data.onCall.map((c, i) => (
            <li
              key={`${c.adminId}-${i}`}
              className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-1 text-xs text-success-fg"
              title={c.customerName ? fill(say("{name} with {customer}"), { name: c.name, customer: c.customerName }) : c.name}
            >
              <span className={cn("h-1.5 w-1.5 rounded-full bg-success-solid", "motion-safe:animate-pulse")} aria-hidden="true" />
              {c.name.split(" ")[0]} · <span className="tabular-nums">{since(c.since, now)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
