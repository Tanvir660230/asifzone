"use client";

import Link from "next/link";
import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import { ArrowRight, History, RotateCcw } from "lucide-react";
import type { StoreSettings } from "@clothing-brand/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api-client";
import { listSettingsHistory, restoreSettingsRevision, type SettingsRevision } from "@/lib/api/settings";
import { formatSettingValue, settingLabel, settingPane } from "@/lib/admin/settings-fields";
import { formatStoreDateTime } from "@/lib/format";
import { UiText, useUiWords } from "@/components/ui/ui-text";

export const SETTINGS_HISTORY_KEY = ["settings-history"] as const;

/**
 * Settings › Change history: every saved change to the store settings, newest first, with each field's value before and
 * after and who saved it. "Put back" restores one change's old values through the normal save (same checks), and the
 * put-back is itself a new entry — nothing in the history is ever rewritten.
 */
export function SettingsHistoryPane({ current, onRestored }: { current: StoreSettings | undefined; onRestored: (settings: StoreSettings) => void }) {
  const { confirm, dialog } = useConfirmDialog();
  const t = useUiWords();
  const query = useInfiniteQuery({
    queryKey: SETTINGS_HISTORY_KEY,
    queryFn: ({ pageParam }) => listSettingsHistory(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const notRestorable = new Set(query.data?.pages[0]?.notRestorable ?? []);
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];

  const restore = useMutation({
    mutationFn: (id: string) => restoreSettingsRevision(id),
    onSuccess: ({ settings, skipped }) => {
      onRestored(settings);
      void query.refetch();
      toast.success(skipped.length > 0 ? "Put back. Images can't be put back; upload them again." : "Put back");
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Couldn't put it back"),
  });

  async function askRestore(rev: SettingsRevision) {
    const restorable = rev.changes.filter((c) => !notRestorable.has(c.field));
    const now = (current ?? {}) as Record<string, unknown>;
    const ok = await confirm("These settings go back to how they were before this change. You can undo this here too.", {
      title: "Put this change back?",
      confirmLabel: "Put back",
      tone: "default",
      details: (
        <ul className="space-y-1.5 text-sm">
          {restorable.map((c) => (
            <li key={c.field} className="ui-inset px-3 py-2">
              <span className="font-medium text-fg"><UiText>{settingLabel(c.field)}</UiText></span>
              <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-fg-muted">
                <span><UiText>Now</UiText> {formatSettingValue(c.field, now[c.field] ?? c.after, t)}</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="font-medium text-fg">{formatSettingValue(c.field, c.before, t)}</span>
              </span>
            </li>
          ))}
        </ul>
      ),
    });
    if (ok) restore.mutate(rev.id);
  }

  if (query.isLoading) {
    return (
      <div className="ui-settings-card space-y-3" aria-busy="true">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="ui-skeleton h-16 w-full rounded-xl" />
        ))}
      </div>
    );
  }
  if (query.isError) {
    return <ErrorState title="Couldn't load the change history" description="Check your connection and try again." onRetry={() => query.refetch()} variant="bordered" />;
  }
  if (items.length === 0) {
    return (
      <EmptyState
        icon={History}
        variant="bordered"
        title="No changes yet"
        description="When anyone saves a store setting, what changed shows here, and you can put it back."
      />
    );
  }

  return (
    // The page header already names it ("Change history"); the card holds only the list.
    <section className="ui-settings-card" aria-label="Saved changes, newest first" data-testid="settings-history">
      {dialog}
      <ol className="divide-y divide-line-subtle">
        {items.map((rev) => {
          const canRestore = rev.changes.some((c) => !notRestorable.has(c.field));
          return (
            <li key={rev.id} className="py-4 first:pt-0 last:pb-0" data-testid="settings-history-item">
              <div className="flex items-start justify-between gap-3">
                <p className="min-w-0 pt-1.5 text-xs text-fg-muted">
                  <span className="font-medium text-fg"><UiText>{rev.adminName ?? "System"}</UiText></span> · {formatStoreDateTime(rev.createdAt)}
                  {rev.restoredFromId && (
                    <Badge variant="info" className="ml-2">
                      <UiText>Restored</UiText>
                    </Badge>
                  )}
                </p>
                {canRestore && (
                  <Button type="button" size="sm" variant="ghost" className="shrink-0" disabled={restore.isPending} onClick={() => askRestore(rev)}>
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Put back
                  </Button>
                )}
              </div>
              <ul className="mt-2 space-y-1.5">
                {rev.changes.map((c) => {
                  const pane = settingPane(c.field);
                  const label = settingLabel(c.field);
                  return (
                    <li key={c.field} className="min-w-0 text-sm">
                      {pane ? (
                        <Link href={`/admin/settings?pane=${pane}`} className="font-medium text-fg hover:underline">
                          <UiText>{label}</UiText>
                        </Link>
                      ) : (
                        <span className="font-medium text-fg"><UiText>{label}</UiText></span>
                      )}
                      <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-1.5 text-fg-muted">
                        <span className="break-words line-through decoration-fg-subtle/60">{formatSettingValue(c.field, c.before, t)}</span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="break-words text-fg">{formatSettingValue(c.field, c.after, t)}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ol>
      {query.hasNextPage && (
        <div className="mt-4 flex justify-center">
          <Button type="button" size="sm" variant="outline" disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>
            {query.isFetchingNextPage ? "Loading…" : "Show older changes"}
          </Button>
        </div>
      )}
    </section>
  );
}
