"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Check, PackageCheck, PackageOpen, PhoneCall, Truck } from "lucide-react";
import { OPERATIONS_STAGES, type OperationsItemRef, type OperationsStageId } from "@clothing-brand/shared";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { callingModeHref } from "@/components/admin/calling/calling-href";
import { orderKeys } from "@/components/admin/orders/order-domain";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import { formatCount } from "@/lib/format";
import { cn } from "@/lib/utils";

export function workItemHref(ref: OperationsItemRef): string {
  return "queue" in ref ? `/admin/orders?queue=${ref.queue}` : `/admin/orders?f.exception=${ref.exception}`;
}

/** Each step's one shortcut — where the work is actually done, not another list to read. */
const STAGE_ACTION: Record<OperationsStageId, { label: string; href?: string; icon: typeof ArrowRight; hint: string }> = {
  confirm: {
    label: "Call next",
    icon: PhoneCall,
    hint: "Opens the next customer to call, with the call buttons.",
  },
  prepare: {
    label: "Open",
    href: "/admin/orders?queue=readyToBook",
    icon: Truck,
    hint: "Select all, then Book courier and Pick list.",
  },
  pack: {
    label: "Tonight's packing",
    href: "/admin/orders/tonight",
    icon: PackageCheck,
    hint: "Print what is in stock, find labels printed earlier, then pack and hand over.",
  },
  dispatch: {
    label: "Open",
    href: "/admin/orders?queue=handoverPending",
    icon: PackageCheck,
    hint: "Select what the rider took, then “Rider took these” — or scan them.",
  },
  delivery: {
    label: "Open",
    href: "/admin/orders?queue=stuckInTransit",
    icon: ArrowRight,
    hint: "Call the customer or check the parcel in Steadfast.",
  },
  returns: {
    label: "Receive",
    href: "/admin/orders/returns-in",
    icon: PackageOpen,
    hint: "Scan the parcel, say what came back, confirm.",
  },
};

/**
 * The counts behind the day's order work: the order stats (shared with the attention poll's cache) and the exception
 * board. Home and Today read the same two keys, so moving between them costs no request.
 */
export function useWorkLineCounts(enabled = true) {
  const stats = useQuery({
    queryKey: orderKeys.stats,
    queryFn: adminOrdersApi.getOrderStats,
    refetchInterval: 60_000,
    enabled,
  });
  const board = useQuery({
    queryKey: [...orderKeys.stats, "exceptions"],
    queryFn: ({ signal }) => adminOrdersApi.getOrderExceptions({ signal }),
    refetchInterval: 60_000,
    enabled,
  });
  const count = (ref: OperationsItemRef): number => ("queue" in ref ? stats.data?.queueCounts?.[ref.queue] : board.data?.exceptions[ref.exception]?.count) ?? 0;
  return {
    count,
    board: board.data,
    loading: stats.isLoading || board.isLoading,
    failed: stats.isError || board.isError,
    refetch: () => {
      void stats.refetch();
      void board.refetch();
    },
  };
}

interface WorkLineProps {
  counts: ReturnType<typeof useWorkLineCounts>;
  /** Which steps to show, in the line's own order. All of them when left out. */
  stages?: readonly OperationsStageId[];
  /** Hide the one-line hints (Home keeps the list short). */
  hints?: boolean;
  className?: string;
}

/**
 * The day's order work as one short list in the order it happens — call, book, pack, hand over, with the courier, returns —
 * each with its count and the one shortcut that does it (docs/WAREHOUSE_OPERATIONS.md §5). Zeros stay quiet. Every
 * number is the server's count of exactly the list it opens.
 */
export function WorkLine({ counts, stages, hints = true, className }: WorkLineProps) {
  const { count, loading } = counts;
  const shown = stages ? OPERATIONS_STAGES.filter((s) => stages.includes(s.id)) : OPERATIONS_STAGES;
  return (
    <Card className={cn("divide-y divide-line-subtle overflow-hidden p-0", className)}>
      {shown.map((stage) => {
        const step = OPERATIONS_STAGES.indexOf(stage) + 1;
        const main = count(stage.primary);
        const extras = stage.more.map((m) => ({ ...m, n: count(m) })).filter((m) => m.n > 0);
        const idle = !loading && main === 0 && extras.length === 0;
        const action = STAGE_ACTION[stage.id];
        return (
          <section
            key={stage.id}
            aria-label={stage.label}
            data-testid={`work-step-${stage.id}`}
            className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4 sm:px-6"
          >
            <span
              className={cn(
                "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-medium tabular-nums",
                idle ? "bg-success-100 text-success-700" : "bg-ink-900/[0.06] text-fg",
              )}
              aria-hidden="true"
            >
              {idle ? <Check size={15} /> : step}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-fg-subtle">{stage.label}</p>
              {loading ? (
                <Skeleton className="mt-1 h-6 w-40" />
              ) : idle ? (
                <p className="mt-0.5 text-fg-muted">Nothing waiting</p>
              ) : (
                <Link href={workItemHref(stage.primary)} className="mt-0.5 block text-fg hover:underline">
                  <span className="font-display text-2xl tabular-nums tracking-tight">{formatCount(main)}</span>{" "}
                  <span className="text-fg-muted">{stage.primary.label}</span>
                </Link>
              )}
              {extras.length > 0 && (
                <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm">
                  {extras.map((m) => (
                    <Link
                      key={"queue" in m ? m.queue : m.exception}
                      href={workItemHref(m)}
                      className={cn("hover:underline", "exception" in m ? "text-warning-700" : "text-fg-muted")}
                    >
                      <span className="tabular-nums">{formatCount(m.n)}</span> {m.label}
                    </Link>
                  ))}
                </p>
              )}
              {hints && !idle && !loading && <p className="mt-1 hidden text-xs text-fg-subtle sm:block">{action.hint}</p>}
            </div>
            {!idle &&
              !loading &&
              (stage.id === "confirm" ? (
                // Calling mode: one customer after another, without coming back here between calls.
                <Link
                  href={callingModeHref("orders")}
                  aria-disabled={main === 0 || undefined}
                  className={cn(buttonVariants({ size: "sm" }), "w-full sm:w-auto", main === 0 && "pointer-events-none opacity-50")}
                >
                  <action.icon size={14} /> {action.label}
                </Link>
              ) : (
                // Open goes where the work is: the stage's main list, or — when that is empty — the first list with something in it.
                <Link
                  href={main === 0 && extras[0] && stage.id !== "returns" ? workItemHref(extras[0]) : action.href!}
                  className={cn(buttonVariants({ size: "sm", variant: "outline" }), "w-full sm:w-auto")}
                >
                  <action.icon size={14} /> {action.label}
                </Link>
              ))}
          </section>
        );
      })}
    </Card>
  );
}
