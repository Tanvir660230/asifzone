"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Scissors } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/admin/empty-state";
import { ModuleTabs } from "@/components/admin/module-tabs";
import { ListPage } from "@/components/admin/patterns/list-page";
import { PermissionState } from "@/components/admin/permission-state";
import { useCapabilities } from "@/hooks/use-capability";
import { getErrorMessage } from "@/lib/api-client";
import * as mfg from "@/lib/api/manufacturing";
import { DISPLAY_LOCALE } from "@clothing-brand/shared";
import { UiText } from "@/components/ui/ui-text";

const num = (n: number) => n.toLocaleString(DISPLAY_LOCALE);

/** ERP OS W5 P3: everyone who makes pieces for the store — open runs first. */
export default function ProducersPage() {
  const { can, ready } = useCapabilities();
  const allowed = can("manufacturing.view");
  const q = useQuery({ queryKey: mfg.producerKeys.list(), queryFn: mfg.listProducers, enabled: allowed });

  if (ready && !allowed) {
    return (
      <div>
        <ModuleTabs />
        <PermissionState icon={Scissors} page="Tailors & factories" />
      </div>
    );
  }
  return (
    <ListPage title="Tailors & factories" description="Who makes your pieces: their runs, pieces still due, your fabric with them and work not billed yet.">
      {q.isLoading && <Skeleton className="h-40 w-full" />}
      {q.isError && <Alert variant="danger" loadFailed title="Couldn't load them" action={<Button size="sm" variant="outline" onClick={() => q.refetch()}>Retry</Button>}>{getErrorMessage(q.error, "")}</Alert>}
      {q.data && q.data.producers.length === 0 && (
        <EmptyState icon={Scissors} title="No tailor or factory yet" description="Choose who makes the pieces when you start a production run; they appear here." />
      )}
      {q.data && q.data.producers.length > 0 && (
        <Card className="overflow-hidden p-0">
          <ul>
            {q.data.producers.map((p) => (
              <li key={p.producer.id} className="border-t border-line-subtle first:border-t-0">
                <Link href={`/admin/manufacturing/producers/${p.producer.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-hover" data-testid="producer-row">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base font-medium text-fg">{p.producer.displayName}</span>
                    <span className="block text-sm text-fg-muted"><UiText>{p.producer.phone ?? p.producer.code} · {num(p.runs)} {p.runs === 1 ? "run" : "runs"}</UiText></span>
                  </span>
                  <span className="text-right">
                    <span className="block text-base font-semibold tabular-nums text-fg">{num(p.piecesDue)}</span>
                    <span className="block text-xs text-fg-muted"><UiText>pieces due</UiText></span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </ListPage>
  );
}
