"use client";

import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, RotateCcw } from "lucide-react";
import type { ShippingZoneRow } from "@clothing-brand/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { ErrorState } from "@/components/ui/empty-state";
import { toast } from "@/components/ui/toast";
import { describeApiError } from "@/lib/api-client";
import { listZoneHistory, restoreZoneRevision, type ZoneRevision } from "@/lib/api/settings";
import { formatPrice, formatStoreDateTime } from "@/lib/format";

/** Under the zones key, so saving a zone refreshes its history too. */
export const ZONE_HISTORY_KEY = ["shipping-zones", "history"] as const;

const LABELS: Record<string, string> = {
  name: "Name",
  priority: "Priority",
  isActive: "On",
  matches: "Areas",
  fee: "Delivery charge",
  freeOverAmount: "Free delivery over",
};

function formatZoneValue(field: string, value: unknown): string {
  if (value === null || value === undefined) return field === "freeOverAmount" ? "No free delivery" : "—";
  if (field === "fee" || field === "freeOverAmount") return formatPrice(Number(value));
  if (field === "isActive") return value ? "On" : "Off";
  if (field === "matches" && Array.isArray(value)) return value.map((m) => String(m).split(":").slice(1).join(":")).join(", ") || "—";
  return String(value);
}

function what(rev: ZoneRevision): "added" | "removed" | "changed" {
  if (rev.changes.every((c) => c.before === null)) return "added";
  // A zone always has a name, so the name going to nothing means the zone was removed.
  return rev.changes.some((c) => c.field === "name" && c.after === null) ? "removed" : "changed";
}

function zoneName(rev: ZoneRevision, zones: ShippingZoneRow[]) {
  const name = rev.changes.find((c) => c.field === "name");
  return zones.find((z) => z.id === rev.entityId)?.name ?? (name ? String(name.after ?? name.before) : "A zone");
}

/**
 * Delivery zones › Recent changes: every zone added, changed or removed, with who did it. "Put back" restores what one
 * change replaced through the normal zone save (same rules); the put-back is itself a new entry. Nothing is rewritten.
 */
export function ZoneHistory({ zones }: { zones: ShippingZoneRow[] }) {
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirmDialog();
  const query = useInfiniteQuery({
    queryKey: ZONE_HISTORY_KEY,
    queryFn: ({ pageParam }) => listZoneHistory(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];

  const restore = useMutation({
    mutationFn: (id: string) => restoreZoneRevision(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["shipping-zones"] });
      toast.success("Put back");
    },
    onError: (err) => toast.error(describeApiError(err, "Couldn't put it back")),
  });

  async function askRestore(rev: ZoneRevision) {
    const removed = what(rev) === "removed";
    const ok = await confirm(removed ? "The zone comes back with its old areas and charge. Checkout uses it straight away." : "This zone goes back to how it was before this change. Checkout uses it straight away.", {
      title: removed ? `Bring back ${zoneName(rev, zones)}?` : "Put this change back?",
      confirmLabel: removed ? "Bring back" : "Put back",
      tone: "default",
      details: removed ? undefined : (
        <ul className="space-y-1.5 text-sm">
          {rev.changes.map((c) => (
            <li key={c.field} className="ui-inset px-3 py-2">
              <span className="font-medium text-fg">{LABELS[c.field] ?? c.field}</span>
              <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-fg-muted">
                <span>{formatZoneValue(c.field, c.after)}</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="font-medium text-fg">{formatZoneValue(c.field, c.before)}</span>
              </span>
            </li>
          ))}
        </ul>
      ),
    });
    if (ok) restore.mutate(rev.id);
  }

  return (
    <section className="mt-8" aria-labelledby="zone-history-title" data-testid="zone-history">
      {dialog}
      <h2 id="zone-history-title" className="mb-3 text-base font-semibold text-fg">
        Recent changes
      </h2>
      {query.isLoading && <div className="ui-skeleton h-24 w-full rounded-2xl" aria-busy="true" aria-label="Loading changes" />}
      {query.isError && <ErrorState title="Couldn't load the changes" onRetry={() => query.refetch()} variant="bordered" />}
      {query.data && items.length === 0 && <p className="text-sm text-fg-muted">No changes yet. When anyone adds, changes or removes a zone, it shows here and can be put back.</p>}
      {items.length > 0 && (
        <ol className="ui-card divide-y divide-line-subtle">
          {items.map((rev) => {
            const kind = what(rev);
            return (
              <li key={rev.id} className="px-4 py-3 sm:px-5" data-testid="zone-history-item">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-fg">
                      {zoneName(rev, zones)}
                      <span className="font-normal text-fg-muted"> · {kind === "added" ? "added" : kind === "removed" ? "removed" : "changed"}</span>
                      {rev.restoredFromId && (
                        <Badge variant="info" className="ml-2">
                          Restored
                        </Badge>
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-fg-muted">
                      {rev.adminName ?? "System"} · {formatStoreDateTime(rev.createdAt)}
                    </p>
                  </div>
                  {kind !== "added" && (
                    <Button type="button" size="sm" variant="ghost" className="shrink-0" disabled={restore.isPending} onClick={() => askRestore(rev)} data-testid="zone-history-restore">
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      {kind === "removed" ? "Bring back" : "Put back"}
                    </Button>
                  )}
                </div>
                {kind === "changed" && (
                  <ul className="mt-2 space-y-1">
                    {rev.changes.map((c) => (
                      <li key={c.field} className="min-w-0 text-sm">
                        <span className="text-fg-muted">{LABELS[c.field] ?? c.field}: </span>
                        <span className="break-words text-fg-muted line-through decoration-fg-subtle/60">{formatZoneValue(c.field, c.before)}</span>
                        <ArrowRight className="mx-1 inline h-3.5 w-3.5 align-[-2px] text-fg-subtle" aria-hidden="true" />
                        <span className="break-words text-fg">{formatZoneValue(c.field, c.after)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {query.hasNextPage && (
        <div className="mt-3 flex justify-center">
          <Button type="button" size="sm" variant="outline" disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>
            {query.isFetchingNextPage ? "Loading…" : "Show older changes"}
          </Button>
        </div>
      )}
    </section>
  );
}
