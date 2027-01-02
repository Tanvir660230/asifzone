"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Minus, Tag } from "lucide-react";
import { offeredOwnTags, type OwnTag, type OwnTagChip, type TaggedKind } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Popover } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { useCapability } from "@/hooks/use-capability";
import { OWN_TAGS_KEY } from "@/hooks/use-own-tags";
import { describeApiError } from "@/lib/api-client";
import { getOwnTags, setOwnTags } from "@/lib/api/own-tags";
import { cn } from "@/lib/utils";
import { OWN_TAG_DOT } from "./own-tag-chips";
import { UiText, useUiWords } from "@/components/ui/ui-text";

/** The rows being tagged and what they carry now: one on an order or customer page, many from a list's selection. */
export interface TaggedRow {
  id: string;
  ownTags?: readonly OwnTagChip[];
}

const REFRESH: Record<TaggedKind, string[]> = {
  orders: ["admin-orders", "admin-order"],
  customers: ["admin-customers", "admin-customer", "admin-order"],
};

/** "Tags" button: each tag ticks on or off at once. On a selection, a tag only some rows have shows a dash, and a tap gives it to all. */
export function OwnTagPicker({ kind, rows, className, onApplied }: { kind: TaggedKind; rows: readonly TaggedRow[]; className?: string; onApplied?: (tag: OwnTag, on: boolean) => void }) {
  const say = useUiWords();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const queryClient = useQueryClient();
  const canManage = useCapability("settings.manage");
  const list = useQuery({ queryKey: OWN_TAGS_KEY, queryFn: getOwnTags, staleTime: 5 * 60_000, enabled: open });
  const orders = kind === "orders";

  const has = (tagId: string) => rows.filter((r) => r.ownTags?.some((t) => t.id === tagId)).length;
  const offered = offeredOwnTags(list.data?.tags ?? [], kind);
  // A tag switched off since can still be taken away from what carries it.
  const old = (list.data?.tags ?? []).filter((t) => !offered.includes(t) && has(t.id) > 0);

  const save = useMutation({
    mutationFn: ({ tag, on }: { tag: OwnTag; on: boolean }) => setOwnTags(kind, { ids: rows.map((r) => r.id), [on ? "add" : "remove"]: [tag.id] }),
    // The ticks are read from the rows, so they move once the rows are fresh.
    onSuccess: (_, { tag, on }) => {
      onApplied?.(tag, on);
      return Promise.all(REFRESH[kind].map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
    },
    onError: (err) => {
      toast.error(describeApiError(err, "The tag couldn't be saved"));
      void queryClient.invalidateQueries({ queryKey: OWN_TAGS_KEY });
    },
  });

  return (
    <>
      <Button ref={ref} variant="outline" size="sm" className={className} onClick={() => setOpen((v) => !v)} aria-haspopup="dialog" aria-expanded={open} data-testid="own-tag-button">
        <Tag size={14} aria-hidden="true" /> Tags
      </Button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={ref} align="start" sheetOnPhone aria-label={say(rows.length > 1 ? (orders ? `Tags for ${rows.length} orders` : `Tags for ${rows.length} customers`) : orders ? "Tags for this order" : "Tags for this customer")} className="w-64 p-1.5">
        {list.isLoading ? (
          <div className="space-y-2 p-2" aria-busy="true" aria-label={say("Loading")}>
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-2/3" />
          </div>
        ) : list.isError ? (
          <div className="p-3 text-sm text-fg-muted">
            <UiText>The tags couldn&rsquo;t be loaded.</UiText>{" "}
            <button type="button" className="text-info-fg hover:underline" onClick={() => void list.refetch()}><UiText>Try again</UiText></button>
          </div>
        ) : offered.length + old.length === 0 ? (
          <p className="p-3 text-sm text-fg-muted">
            <UiText>{orders ? "No tags for orders yet." : "No tags for customers yet."}</UiText>{" "}
            <UiText>{canManage ? "Make your own, such as “Gift” or “Call before sending”." : "The owner can add them in Settings."}</UiText>
          </p>
        ) : (
          <ul className="max-h-72 overflow-y-auto">
            {[...offered, ...old].map((t) => {
              const count = has(t.id);
              const all = count === rows.length;
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={all ? true : count > 0 ? "mixed" : false}
                    disabled={save.isPending}
                    onClick={() => save.mutate({ tag: t, on: offered.includes(t) && !all })}
                    className="ui-menu-item min-h-9 max-sm:min-h-11"
                  >
                    <span className={cn("flex h-4 w-4 shrink-0 items-center justify-center rounded border", count > 0 ? "border-accent bg-accent text-accent-fg" : "border-line-strong")} aria-hidden="true">
                      {all ? <Check size={12} /> : count > 0 ? <Minus size={12} /> : null}
                    </span>
                    <span className={cn("h-2 w-2 shrink-0 rounded-full", OWN_TAG_DOT[t.colour])} aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{t.name}</span>
                    {rows.length > 1 && count > 0 && <span className="text-xs tabular-nums opacity-70"><UiText>{count} of {rows.length}</UiText></span>}
                    {t.hidden && <span className="text-xs opacity-70"><UiText>Off</UiText></span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {canManage && (
          <Link href="/admin/settings?pane=tags" className="ui-menu-item mt-1 border-t border-line-subtle text-fg-muted">
            <UiText>{offered.length ? "Edit the tags" : "Make your tags"}</UiText>
          </Link>
        )}
      </Popover>
    </>
  );
}
