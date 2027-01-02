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
import { UiText } from "@/components/ui/ui-text";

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
  /** "strip": the steps side by side as one pipeline, the next one to do marked (Home's Everything view, design programme
   * 2026-12-24, ChatGPT concept 02). "list" (default): one step per row with its shortcut. */
  layout?: "list" | "strip";
  className?: string;
}

/**
 * The day's order work as one short list in the order it happens — call, book, pack, hand over, with the courier, returns —
 * each with its count and the one shortcut that does it (docs/WAREHOUSE_OPERATIONS.md §5). Zeros stay quiet. Every
 * number is the server's count of exactly the list it opens.
 */
export function WorkLine({ counts, stages, hints = true, layout = "list", className }: WorkLineProps) {
  const { count, loading } = counts;
  const shown = stages ? OPERATIONS_STAGES.filter((s) => stages.includes(s.id)) : OPERATIONS_STAGES;
  if (layout === "strip") return <WorkStrip counts={counts} shown={shown} className={className} />;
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
                idle ? "bg-success-100 text-success-fg" : "bg-accent/[0.06] text-fg",
              )}
              aria-hidden="true"
            >
              {idle ? <Check size={15} /> : step}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-fg-subtle"><UiText>{stage.label}</UiText></p>
              {loading ? (
                <Skeleton className="mt-1 h-6 w-40" />
              ) : idle ? (
                <p className="mt-0.5 text-fg-muted"><UiText>Nothing waiting</UiText></p>
              ) : (
                <Link href={workItemHref(stage.primary)} className="mt-0.5 block text-fg hover:underline">
                  <span className="font-display text-2xl tabular-nums tracking-tight">{formatCount(main)}</span>{" "}
                  <span className="text-fg-muted"><UiText>{stage.primary.label}</UiText></span>
                </Link>
              )}
              {extras.length > 0 && (
                <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm">
                  {extras.map((m) => (
                    <Link
                      key={"queue" in m ? m.queue : m.exception}
                      href={workItemHref(m)}
                      className={cn("hover:underline", "exception" in m ? "text-warning-fg" : "text-fg-muted")}
                    >
                      <span className="tabular-nums">{formatCount(m.n)}</span> <UiText>{m.label}</UiText>
                    </Link>
                  ))}
                </p>
              )}
              {hints && !idle && !loading && <p className="mt-1 hidden text-xs text-fg-subtle sm:block"><UiText>{action.hint}</UiText></p>}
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
                  <action.icon size={14} /> <UiText>{action.label}</UiText>
                </Link>
              ) : (
                // Open goes where the work is: the stage's main list, or — when that is empty — the first list with something in it.
                <Link
                  href={main === 0 && extras[0] && stage.id !== "returns" ? workItemHref(extras[0]) : action.href!}
                  className={cn(buttonVariants({ size: "sm", variant: "outline" }), "w-full sm:w-auto")}
                >
                  <action.icon size={14} /> <UiText>{action.label}</UiText>
                </Link>
              ))}
          </section>
        );
      })}
    </Card>
  );
}

/** The work line as a pipeline: each step's count and name in a tile that opens where the work is done; the first step with
 * work waiting is marked as the next one. Zeros stay quiet with a tick. Six tiles: three a row on a phone, all six from lg. */
function WorkStrip({ counts, shown, className }: { counts: ReturnType<typeof useWorkLineCounts>; shown: typeof OPERATIONS_STAGES; className?: string }) {
  const { count, loading } = counts;
  const rows = shown.map((stage) => {
    const main = count(stage.primary);
    const extras = stage.more.map((m) => ({ ...m, n: count(m) })).filter((m) => m.n > 0);
    return { stage, main, extras, idle: !loading && main === 0 && extras.length === 0 };
  });
  // Next: the first step whose own list has work; failing that, the first with anything waiting (escalated calls, a late handover).
  const next = (rows.find((r) => r.main > 0) ?? rows.find((r) => !r.idle))?.stage.id;
  return (
    <Card className={cn("p-3 sm:p-4", className)}>
      <ol className={cn("grid grid-cols-3 gap-2 sm:gap-3", shown.length >= 6 ? "lg:grid-cols-6" : shown.length >= 4 && "lg:grid-cols-4")}>
        {rows.map(({ stage, main, extras, idle }) => {
          const action = STAGE_ACTION[stage.id];
          const href = stage.id === "confirm" ? callingModeHref("orders") : main === 0 && extras[0] && stage.id !== "returns" ? workItemHref(extras[0]) : (action.href ?? workItemHref(stage.primary));
          const isNext = !loading && stage.id === next;
          // Under the number: an exception first (amber), otherwise the step's other waiting work when its own list is empty.
          const warn = extras.find((m) => "exception" in m);
          const sub = warn ?? (main === 0 ? extras[0] : undefined);
          return (
            <li key={stage.id} className="min-w-0" data-testid={`work-step-${stage.id}`}>
              <Link
                href={href}
                aria-label={`${stage.label}: ${formatCount(main)} ${stage.primary.label}${isNext ? " — next" : ""}`}
                className={cn(
                  "group flex h-full min-h-[4.5rem] flex-col justify-between gap-1 rounded-xl border px-3 py-2.5 transition-colors duration-fast ease-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
                  isNext ? "border-success-line bg-success-soft hover:border-success-solid/40" : "border-line bg-surface hover:border-line-strong",
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className={cn("text-xs font-medium", isNext ? "text-success-fg" : "text-fg-subtle")}><UiText>{stage.label}</UiText></span>
                  {idle ? <Check size={13} className="text-success-fg" aria-hidden="true" /> : isNext ? <span className="text-xs font-semibold text-success-fg"><UiText>Next</UiText></span> : null}
                </span>
                {loading ? (
                  <Skeleton className="h-6 w-10" />
                ) : (
                  <span className={cn("font-display text-2xl leading-none tabular-nums tracking-tight", idle ? "text-fg-subtle" : "text-fg")}>{formatCount(main)}</span>
                )}
                {sub && <span className={cn("truncate text-xs", warn ? "text-warning-fg" : "text-fg-muted")}>{formatCount(sub.n)} <UiText>{sub.label}</UiText></span>}
              </Link>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
