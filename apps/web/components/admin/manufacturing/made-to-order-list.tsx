"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useCapabilities } from "@/hooks/use-capability";
import { getErrorMessage } from "@/lib/api-client";
import { getOpenDemands, openDemandsKey } from "@/lib/api/manufacturing";
import { DISPLAY_LOCALE } from "@clothing-brand/shared";
import { UiText } from "@/components/ui/ui-text";

/** Production home › Made to order (ERP OS W5 P4): every customer order waiting on a run, ready ones first so they get
 * packed. Hidden when no order waits — the section only appears once "Make it" has been used. */
export function MadeToOrderList() {
  const { can } = useCapabilities();
  const allowed = can("manufacturing.view");
  const q = useQuery({ queryKey: openDemandsKey, queryFn: getOpenDemands, enabled: allowed });

  if (!allowed) return null;
  if (q.isLoading) return <Skeleton className="h-32 w-full" />;
  if (q.isError) {
    return <Alert variant="danger" loadFailed title="Made-to-order list couldn't be loaded" action={<Button size="sm" variant="outline" onClick={() => q.refetch()}>Retry</Button>}>{getErrorMessage(q.error, "")}</Alert>;
  }
  const rows = q.data?.demands ?? [];
  if (!rows.length) return null;

  return (
    <Card className="overflow-hidden p-0" data-testid="made-to-order-list">
      <div className="flex items-baseline justify-between gap-3 px-4 pb-2 pt-4">
        <h2 className="ui-heading"><UiText>Made to order</UiText></h2>
        <p className="text-sm text-fg-muted tabular-nums">
          <UiText>{rows.length.toLocaleString(DISPLAY_LOCALE)} waiting</UiText>
          {q.data!.ready > 0 && <> · <span className="font-medium text-success-fg"><UiText>{q.data!.ready.toLocaleString(DISPLAY_LOCALE)} ready to pack</UiText></span></>}
        </p>
      </div>
      <ul>
        {rows.map((d) => (
          <li key={d.id} className="border-t border-line-subtle">
            <Link href={`/admin/orders/${d.order.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-hover" data-testid="made-to-order-row">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-fg">
                  {d.order.customerName} <span className="font-mono text-xs font-normal text-fg-muted">{d.order.number}</span>
                </p>
                <p className="line-clamp-2 text-xs text-fg-muted">
                  {d.quantity.toLocaleString(DISPLAY_LOCALE)} × {d.product}{d.label && ` · ${d.label}`} — {d.run.number}{d.run.producer && ` · ${d.run.producer}`}
                </p>
              </div>
              <Badge variant={d.ready ? "success" : "info"} className="shrink-0"><UiText>{d.ready ? "Ready to pack" : "Being made"}</UiText></Badge>
              <ChevronRight className="size-4 shrink-0 text-fg-subtle" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
