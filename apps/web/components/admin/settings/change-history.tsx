"use client";

import type { ReactNode } from "react";
import { useInfiniteQuery, useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { ArrowRight, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { ErrorState } from "@/components/ui/empty-state";
import { toast } from "@/components/ui/toast";
import { describeApiError } from "@/lib/api-client";
import type { ConfigRevision } from "@/lib/api/settings";
import { formatStoreDateTime } from "@/lib/format";
import { UiText, useUiWords } from "@/components/ui/ui-text";

export type ChangeKind = "added" | "removed" | "changed";

/** One entity per row (zones, rules): every field going from nothing = added; the name going to nothing = removed. */
export function changeKind(rev: ConfigRevision): ChangeKind {
  if (rev.changes.every((c) => c.before === null)) return "added";
  return rev.changes.some((c) => c.field === "name" && c.after === null) ? "removed" : "changed";
}

/** The name a per-row change is about: the row's current name, else the name the change saw. */
export function changedName(rev: ConfigRevision, current: ReadonlyArray<{ id: string; name: string }>, fallback: string) {
  const name = rev.changes.find((c) => c.field === "name");
  return current.find((r) => r.id === rev.entityId)?.name ?? (name ? String(name.after ?? name.before) : fallback);
}

interface Props {
  /** Under the list's own key, so saving the list refreshes its history too. */
  queryKey: QueryKey;
  load: (before: string | null) => Promise<{ items: ConfigRevision[]; nextCursor: string | null }>;
  restore: (id: string) => Promise<unknown>;
  /** Refreshed after a put-back (the list the history belongs to). */
  invalidate: QueryKey;
  label: (field: string) => string;
  /** `t` puts the fixed words in the reader's language; what someone typed stays as it is. */
  format: (field: string, value: unknown, t: (phrase: string) => string) => string;
  /** Per-row scopes: what the change is about ("Inside Dhaka"). Leave out for one settings page. */
  title?: (rev: ConfigRevision) => string;
  /** Per-row scopes: "zone", "rule" — enables added / removed / bring back. */
  noun?: "zone" | "rule";
  empty: string;
  heading?: ReactNode;
  testId: string;
}

/**
 * Recent changes (ERP OS W2, docs/modules/configuration): who changed what, each field's before → after, and "Put back",
 * which restores one change through the normal save (same checks). The put-back is a new entry; nothing is rewritten.
 */
export function ChangeHistory({ queryKey, load, restore, invalidate, label, format, title, noun, empty, heading = "Recent changes", testId }: Props) {
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirmDialog();
  const t = useUiWords();
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => load(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];

  const put = useMutation({
    mutationFn: restore,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: invalidate });
      void queryClient.invalidateQueries({ queryKey });
      toast.success("Put back");
    },
    onError: (err) => toast.error(describeApiError(err, "Couldn't put it back")),
  });

  async function ask(rev: ConfigRevision) {
    const kind = noun ? changeKind(rev) : "changed";
    const removed = kind === "removed";
    const ok = await confirm(removed ? (noun === "zone" ? "The zone comes back as it was and works straight away." : "The rule comes back as it was and works straight away.") : "These go back to how they were before this change, straight away. You can undo this here too.", {
      title: removed ? `Bring back ${title?.(rev) ?? `this ${noun}`}?` : "Put this change back?",
      confirmLabel: removed ? "Bring back" : "Put back",
      tone: "default",
      details: removed ? undefined : (
        <ul className="space-y-1.5 text-sm">
          {rev.changes.map((c) => (
            <li key={c.field} className="ui-inset px-3 py-2">
              <span className="font-medium text-fg"><UiText>{label(c.field)}</UiText></span>
              <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-fg-muted">
                <span className="break-words">{format(c.field, c.after, t)}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="break-words font-medium text-fg">{format(c.field, c.before, t)}</span>
              </span>
            </li>
          ))}
        </ul>
      ),
    });
    if (ok) put.mutate(rev.id);
  }

  return (
    <section className="mt-8" aria-labelledby={`${testId}-title`} data-testid={testId}>
      {dialog}
      <h2 id={`${testId}-title`} className="ui-subheading mb-3">
        <UiText>{heading}</UiText>
      </h2>
      {query.isLoading && <div className="ui-skeleton h-24 w-full rounded-2xl" aria-busy="true" aria-label="Loading changes" />}
      {query.isError && <ErrorState title="Couldn't load the changes" onRetry={() => query.refetch()} variant="bordered" />}
      {query.data && items.length === 0 && <p className="text-sm text-fg-muted"><UiText>{empty}</UiText></p>}
      {items.length > 0 && (
        <ol className="ui-card divide-y divide-line-subtle">
          {items.map((rev) => {
            const kind = noun ? changeKind(rev) : "changed";
            return (
              <li key={rev.id} className="px-4 py-3 sm:px-5" data-testid={`${testId}-item`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-fg">
                      {title ? title(rev) : (rev.adminName ?? t("System"))}
                      {title && <span className="font-normal text-fg-muted"> · <UiText>{kind}</UiText></span>}
                      {rev.restoredFromId && (
                        <Badge variant="info" className="ml-2">
                          <UiText>Restored</UiText>
                        </Badge>
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-fg-muted">
                      <UiText>{title ? `${rev.adminName ?? "System"} · ` : ""}
                      {formatStoreDateTime(rev.createdAt)}</UiText>
                    </p>
                  </div>
                  {kind !== "added" && (
                    <Button type="button" size="sm" variant="ghost" className="shrink-0" disabled={put.isPending} onClick={() => ask(rev)} data-testid={`${testId}-restore`}>
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      {kind === "removed" ? "Bring back" : "Put back"}
                    </Button>
                  )}
                </div>
                {kind === "changed" && (
                  <ul className="mt-2 space-y-1">
                    {rev.changes.map((c) => (
                      <li key={c.field} className="min-w-0 text-sm">
                        <span className="text-fg-muted"><UiText>{label(c.field)}</UiText>: </span>
                        <span className="break-words text-fg-muted line-through decoration-fg-subtle/60">{format(c.field, c.before, t)}</span>
                        <ArrowRight className="mx-1 inline h-3.5 w-3.5 align-[-2px] text-fg-subtle" aria-hidden="true" />
                        <span className="break-words text-fg">{format(c.field, c.after, t)}</span>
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
