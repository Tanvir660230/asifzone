"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Headset, X } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import { formatCount } from "@/lib/format";
import { cn } from "@/lib/utils";
import { orderKeys, useOrderPermissions } from "@/components/admin/orders/order-domain";
import { AutoDialSwitch, useAutoDial, useLineReady } from "./calling-parts";
import { useCoversShell } from "@/components/admin/softphone/call-surface";
import { callingModeHref, type CallingQueue } from "./calling-href";
import { OrderQueue } from "./order-queue";
import { LeadQueue, useDueLeads } from "./lead-queue";
import { UiText } from "@/components/ui/ui-text";

const myDayKey = ["calling", "my-day"] as const;

/**
 * Calling mode: a full screen for working through calls, one customer at a time — orders waiting for their
 * confirmation call, then incomplete orders. Writing down what happened moves on to the next customer by itself; there
 * is no list to go back to. Close returns to where it was opened from.
 */
export function CallingMode() {
  const router = useRouter();
  const params = useSearchParams();
  const queue: CallingQueue = params.get("queue") === "leads" ? "leads" : "orders";
  const perms = useOrderPermissions();
  const queryClient = useQueryClient();
  const [autoDial, setAutoDial] = useAutoDial();
  // This screen covers the shell — and the call's own column with it — so the call floats above it, on the right,
  // where the space below is kept free for it while the browser line can dial.
  useCoversShell();
  const lineReady = useLineReady();

  const stats = useQuery({ queryKey: orderKeys.stats, queryFn: adminOrdersApi.getOrderStats, refetchInterval: 30_000 });
  const myDay = useQuery({ queryKey: myDayKey, queryFn: adminOrdersApi.getMyCallingDay, refetchInterval: 60_000 });
  const { due: dueLeads } = useDueLeads();
  const counts: Record<CallingQueue, number | undefined> = { orders: stats.data?.queueCounts.callNow, leads: dueLeads.length };

  // Always back to the list the queue belongs to — history may hold New order (after "make the order").
  const close = () => router.push(queue === "leads" ? "/admin/orders/incomplete" : "/admin/orders");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A dialog open on top (change size, price, status) takes Escape for itself.
      if (e.key === "Escape" && document.querySelectorAll("[aria-modal='true']").length <= 1) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  // A call written down changes the counts and "your day".
  const onDone = () => {
    void queryClient.invalidateQueries({ queryKey: myDayKey });
    void queryClient.invalidateQueries({ queryKey: orderKeys.stats });
  };

  // Rendered into <body> once mounted, so the server's HTML and the first client render agree.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  const day = myDay.data;

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Calling mode" data-surface="admin" className="fixed inset-0 z-overlay flex flex-col bg-canvas pt-[env(safe-area-inset-top)]">
      <header className="border-b border-line-subtle px-4 pb-3 pt-3">
        <h1 className="sr-only"><UiText>Calling mode</UiText></h1>
        <div className="flex max-w-5xl items-center gap-3">
          <button type="button" onClick={close} aria-label="Close calling mode" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent/[0.05] text-fg hover:bg-accent/[0.08]">
            <X size={20} />
          </button>
          <div role="tablist" aria-label="Who to call" className="inline-flex min-w-0 rounded-full bg-accent/[0.05] p-1">
            {(["orders", "leads"] as const).map((q) => (
              <button
                key={q}
                type="button"
                role="tab"
                aria-selected={queue === q}
                onClick={() => router.replace(callingModeHref(q))}
                className={cn("min-h-[36px] whitespace-nowrap rounded-full px-3.5 text-sm font-medium transition-colors", queue === q ? "bg-surface text-fg shadow-sm" : "text-fg-muted hover:text-fg")}
              >
                {q === "orders" ? "To confirm" : "Incomplete"}
                {counts[q] !== undefined && <span className={cn("ml-1.5 tabular-nums", queue === q ? "text-fg-muted" : "")}>{formatCount(counts[q]!)}</span>}
              </button>
            ))}
          </div>
          <div className="ml-auto">
            <AutoDialSwitch on={autoDial} onChange={setAutoDial} />
          </div>
        </div>
        {day && (
          <p className="mt-2 max-w-5xl text-xs tabular-nums text-fg-muted" data-testid="calling-my-day">
            {day.calls === 0 ? (
              "No calls yet today — your count shows here."
            ) : (
              <>
                Today you made <span className="font-semibold text-fg">{formatCount(day.calls)}</span> {day.calls === 1 ? "call" : "calls"}
              </>
            )}
            {day.confirmed > 0 && <> · <span className="font-semibold text-success-fg">{formatCount(day.confirmed)}</span> confirmed</>}
            {day.cancelled > 0 && <> · {formatCount(day.cancelled)} cancelled</>}
            {day.leadsOrdered > 0 && <> · <span className="font-semibold text-fg">{formatCount(day.leadsOrdered)}</span> from incomplete</>}
          </p>
        )}
      </header>

      <div className={cn("flex min-h-0 flex-1 flex-col", lineReady && "lg:pr-[24.5rem]")} data-testid="calling-body">
        {!perms.ready ? null : !perms.manage ? (
          <div className="p-4">
            <EmptyState icon={Headset} title="Calling is for staff who manage orders" description="Ask an owner or manager to give you order access." />
          </div>
        ) : queue === "orders" ? (
          <OrderQueue key="orders" autoDial={autoDial} onDone={onDone} />
        ) : (
          <LeadQueue key="leads" autoDial={autoDial} onDone={onDone} />
        )}
      </div>
    </div>,
    document.body,
  );
}
