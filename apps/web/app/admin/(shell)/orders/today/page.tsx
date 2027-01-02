"use client";

import Link from "next/link";
import { ArrowRight, Check, ClipboardList, ScanLine, Tag } from "lucide-react";
import { EXCEPTION_CENTER_IDS, ORDER_EXCEPTION_INFO, type OrderExceptionId } from "@clothing-brand/shared";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { ListPage } from "@/components/admin/patterns/list-page";
import { WorkLine, useWorkLineCounts } from "@/components/admin/orders/work-line";
import { formatCount, formatStoreTime } from "@/lib/format";
import { UiText, useUiWords } from "@/components/ui/ui-text";

/** How long ago, in the unit a person thinks in: minutes, hours, then days. */
function age(iso: string | null): string | null {
  if (!iso) return null;
  const h = (Date.now() - new Date(iso).getTime()) / 3_600_000;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `${Math.round(h)} h`;
  return `${Math.round(h / 24)} d`;
}

/**
 * Today (docs/WAREHOUSE_OPERATIONS.md §5): the day's order work as one short list in the order it happens — call, book,
 * pack, hand over, with the courier, returns — each with its count and the one shortcut that does it. Zeros stay quiet. Below,
 * the Exception Center: facts that disagree. Every number is the server's count of exactly the list it opens.
 */
export default function TodayOperationsPage() {
  const t = useUiWords();
  const counts = useWorkLineCounts();
  const { board: boardData, loading, failed } = counts;
  const open = EXCEPTION_CENTER_IDS.filter((id) => (boardData?.exceptions[id]?.count ?? 0) > 0);

  return (
    <ListPage
      title="Today"
      description={boardData ? t("Your order work, in order. Updated {time}.").replace("{time}", formatStoreTime(boardData.generatedAt)) : "Your order work, in order."}
      action={
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/orders/dispatch" className={buttonVariants({ variant: "outline", size: "sm" })}>
            <ScanLine size={14} /> <UiText>Dispatch scan</UiText>
          </Link>
          <Link href="/admin/orders/product-labels" className={buttonVariants({ variant: "outline", size: "sm" })}>
            <Tag size={14} /> <UiText>Labels</UiText>
          </Link>
        </div>
      }
      className="space-y-6 max-sm:space-y-4"
    >
      {failed ? (
        <ErrorState
          description="Today's counts didn't load. The orders list still works."
          onRetry={counts.refetch}
        />
      ) : (
        <>
          <WorkLine counts={counts} />

          <section aria-labelledby="exceptions-title" className="space-y-3">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="exceptions-title" className="ui-heading">
                <UiText>Things that don&apos;t add up</UiText>
              </h2>
              {boardData && open.length > 0 && <p className="text-sm text-fg-subtle">{open.length} to look at</p>}
            </div>
            <Card className="divide-y divide-line-subtle overflow-hidden p-0">
              {loading && (
                <div className="p-4">
                  <Skeleton className="h-4 w-1/3" />
                  <Skeleton className="mt-2 h-3 w-2/3" />
                </div>
              )}
              {!loading && open.length === 0 && (
                <div className="flex items-center gap-3 p-4 text-sm text-fg-muted">
                  <Check size={18} className="text-success-fg" aria-hidden="true" />
                  <UiText>Order, courier and stock records agree.</UiText>
                </div>
              )}
              {open.map((id) => (
                <ExceptionRow key={id} id={id} count={boardData!.exceptions[id]!.count} oldestAt={boardData!.exceptions[id]!.oldestAt} />
              ))}
            </Card>
          </section>

          <p className="flex items-center gap-1.5 text-xs text-fg-subtle">
            <ClipboardList size={13} aria-hidden="true" /> <UiText>Picking several orders? Select them on the list and choose Pick list.</UiText>
          </p>
        </>
      )}
    </ListPage>
  );
}

function ExceptionRow({ id, count, oldestAt }: { id: OrderExceptionId; count: number; oldestAt: string | null }) {
  const info = ORDER_EXCEPTION_INFO[id];
  const oldest = age(oldestAt);
  return (
    <Link href={`/admin/orders?f.exception=${id}`} className="group flex items-start gap-4 p-4 hover:bg-accent/[0.03] focus-visible:bg-accent/[0.03] focus-visible:outline-none sm:px-6">
      <span className="mt-0.5 min-w-[2.5rem] text-right font-display text-xl tabular-nums tracking-tight text-fg">{formatCount(count)}</span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-medium text-fg">{info.label}</span>
          {oldest && <span className="text-xs text-fg-subtle">oldest {oldest}</span>}
        </span>
        <span className="mt-0.5 block text-sm text-fg">{info.action}</span>
      </span>
      <ArrowRight size={16} className="mt-1 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
    </Link>
  );
}
