"use client";

import { useId, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ChevronDown, Plus, X } from "lucide-react";
import { REASON_LABEL_MAX, REASON_LISTS, REASON_LIST_DEFS, REASON_LIST_MAX, mergeReasonList, offeredReasons, type ReasonListKey, type StaffReason } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { REASON_LISTS_KEY } from "@/hooks/use-staff-reasons";
import { describeApiError } from "@/lib/api-client";
import { getReasonLists, listReasonHistory, restoreReasonRevision, saveReasonList } from "@/lib/api/reason-lists";
import { cn } from "@/lib/utils";
import { ChangeHistory } from "./change-history";
import { UiText } from "@/components/ui/ui-text";

type Item = Pick<StaffReason, "id" | "label" | "meaning" | "hidden">;
const plain = (items: readonly Item[]): Item[] => items.map(({ id, label, meaning, hidden }) => ({ id, label, meaning, hidden }));
const newId = () => `own_${Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("")}`;
const meaningLabel = (list: ReasonListKey, meaning: string | null) => REASON_LIST_DEFS[list].meanings?.find((m) => m.value === meaning)?.label ?? "";

/**
 * Settings › Reasons (docs/REASON_LISTS.md): each list of reasons staff pick from, opened one at a time. Rename, reorder,
 * hide, or add one; on lists a report counts, an added reason says which built-in reason it counts as.
 */
export function ReasonsPane() {
  const query = useQuery({ queryKey: REASON_LISTS_KEY, queryFn: getReasonLists });
  const [open, setOpen] = useState<ReasonListKey | null>("cancel");

  if (query.isLoading) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading">
        {REASON_LISTS.map((l) => (
          <Skeleton key={l} className="h-20 w-full rounded-2xl" />
        ))}
      </div>
    );
  }
  if (!query.data) return <ErrorState title="The reasons couldn't be loaded" onRetry={() => query.refetch()} variant="bordered" />;
  const { lists } = query.data;

  return (
    <div data-testid="reasons-pane">
      <div className="space-y-4">
        {REASON_LISTS.map((list) => (
          <ListCard key={list} list={list} saved={lists[list].items} version={lists[list].version} open={open === list} onToggle={() => setOpen(open === list ? null : list)} />
        ))}
      </div>
      <ChangeHistory
        queryKey={[...REASON_LISTS_KEY, "history"]}
        invalidate={REASON_LISTS_KEY}
        load={listReasonHistory}
        restore={restoreReasonRevision}
        label={() => "Reasons"}
        format={(_, value) => describeItems(value)}
        title={(rev) => REASON_LIST_DEFS[rev.entityId as ReasonListKey]?.title ?? "Reasons"}
        empty="No changes yet. When anyone changes a list, it shows here and can be put back."
        testId="reasons-history"
      />
    </div>
  );
}

function describeItems(value: unknown): string {
  return offeredReasons((Array.isArray(value) ? value : []) as StaffReason[]).map((r) => r.label).join(", ");
}

function ListCard({ list, saved, version, open, onToggle }: { list: ReasonListKey; saved: StaffReason[]; version: string | null; open: boolean; onToggle: () => void }) {
  const def = REASON_LIST_DEFS[list];
  const queryClient = useQueryClient();
  const bodyId = useId();
  const focusId = useRef<string | null>(null);
  // null until something is changed: the card then shows what is saved. A closed card keeps its draft.
  const [draft, setDraft] = useState<Item[] | null>(null);
  const items = draft ?? plain(saved);
  const savedIds = new Set(saved.map((r) => r.id));
  const builtIn = new Set(def.builtIn.map((r) => r.id));
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(plain(saved));
  const short = items.find((r) => r.label.trim().length < 2);
  const checked = dirty && !short ? mergeReasonList(list, saved, items.map((r) => ({ ...r, label: r.label.trim() }))) : null;
  const problem = short ? "Write each reason in at least 2 letters" : checked && "problem" in checked ? checked.problem : null;
  const hidden = items.filter((r) => r.hidden).length;

  const set = (id: string, patch: Partial<Item>) => setDraft(items.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const move = (i: number, by: -1 | 1) => {
    const next = [...items];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    setDraft(next);
  };
  const add = () => {
    const id = newId();
    focusId.current = id;
    // Above "Other", which reads best last.
    const at = items.at(-1)?.id === def.locked ? items.length - 1 : items.length;
    setDraft([...items.slice(0, at), { id, label: "", meaning: def.meanings ? "" : null, hidden: false }, ...items.slice(at)]);
  };

  const save = useMutation({
    mutationFn: () => saveReasonList(list, { items: items.map((r) => ({ ...r, label: r.label.trim() })), version }),
    onSuccess: (data) => {
      queryClient.setQueryData(REASON_LISTS_KEY, data);
      void queryClient.invalidateQueries({ queryKey: [...REASON_LISTS_KEY, "history"] });
      setDraft(null);
      toast.success("Saved. Staff see the new list the next time they open the page");
    },
    onError: (err) => toast.error(describeApiError(err, "That couldn't be saved")),
  });

  return (
    <section className="ui-settings-card" aria-labelledby={`${bodyId}-title`} data-testid={`reasons-${list}`}>
      <h2 className="text-left">
        <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={onToggle} className="flex w-full items-start justify-between gap-3 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-accent/40">
          <span className="min-w-0">
            <span id={`${bodyId}-title`} className="ui-settings-card-title block">{def.title}</span>
            <span className="ui-settings-card-desc block">{def.where}</span>
          </span>
          <span className="flex shrink-0 items-center gap-2 pt-0.5 text-xs text-fg-muted">
            {dirty && !open ? "Not saved" : <span className="tabular-nums"><UiText>{items.length - hidden} shown</UiText></span>}
            <ChevronDown className={cn("h-4 w-4 transition-transform duration-fast", open && "rotate-180")} aria-hidden="true" />
          </span>
        </button>
      </h2>

      {open && (
        <div id={bodyId} className="mt-4">
          <ul className="divide-y divide-line-subtle border-y border-line-subtle">
            {items.map((r, i) => {
              const name = r.label.trim() || "this reason";
              const isBuiltIn = builtIn.has(r.id);
              return (
                <li key={r.id} className={cn("grid items-center gap-x-3 gap-y-2 py-3", def.meanings ? "grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[auto_minmax(0,1fr)_12rem_auto]" : "grid-cols-[auto_minmax(0,1fr)_auto]")} data-testid="reason-row">
                  <div className={cn("flex gap-1", def.meanings && "max-sm:order-4")}>
                    <IconButton type="button" aria-label={`Move ${name} up`} disabled={i === 0 || save.isPending} onClick={() => move(i, -1)}>
                      <ArrowUp className="h-4 w-4" aria-hidden="true" />
                    </IconButton>
                    <IconButton type="button" aria-label={`Move ${name} down`} disabled={i === items.length - 1 || save.isPending} onClick={() => move(i, 1)}>
                      <ArrowDown className="h-4 w-4" aria-hidden="true" />
                    </IconButton>
                  </div>
                  <Input
                    aria-label={isBuiltIn ? `Words for "${def.builtIn.find((b) => b.id === r.id)!.label}"` : "New reason"}
                    value={r.label}
                    maxLength={REASON_LABEL_MAX}
                    autoComplete="off"
                    placeholder="What staff will tap"
                    className={cn(r.hidden && "text-fg-muted", def.meanings && "max-sm:order-1")}
                    ref={(el) => {
                      if (el && focusId.current === r.id) {
                        focusId.current = null;
                        el.focus();
                      }
                    }}
                    onChange={(e) => set(r.id, { label: e.target.value })}
                  />
                  {def.meanings && (
                    <div className="min-w-0 max-sm:order-3">
                      {isBuiltIn ? (
                        <p className="truncate text-xs text-fg-subtle"><UiText>{r.label.trim() === meaningLabel(list, r.meaning) ? "Built in" : `Counts as ${meaningLabel(list, r.meaning)}`}</UiText></p>
                      ) : (
                        <Select aria-label={`What ${name} counts as in reports`} value={r.meaning ?? ""} onChange={(e) => set(r.id, { meaning: e.target.value })}>
                          <option value="" disabled><UiText>Counts as…</UiText></option>
                          {def.meanings.map((m) => (
                            <option key={m.value} value={m.value}><UiText>{m.label}</UiText></option>
                          ))}
                        </Select>
                      )}
                    </div>
                  )}
                  <div className={cn("flex min-w-11 justify-end", def.meanings && "max-sm:order-2")}>
                    {!savedIds.has(r.id) ? (
                      <IconButton type="button" aria-label={`Remove ${name}`} onClick={() => setDraft(items.filter((x) => x.id !== r.id))}>
                        <X className="h-4 w-4" aria-hidden="true" />
                      </IconButton>
                    ) : r.id === def.locked ? (
                      <span className="text-xs text-fg-subtle"><UiText>Always</UiText></span>
                    ) : (
                      <Switch checked={!r.hidden} disabled={save.isPending} onChange={(on) => set(r.id, { hidden: !on })} aria-label={`Show ${name} to staff`} />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button type="button" variant="outline" size="sm" disabled={items.length >= REASON_LIST_MAX || save.isPending} onClick={add} data-testid="reason-add">
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add a reason
            </Button>
            <p className="min-w-0 flex-1 basis-56 text-xs text-fg-subtle">
              <UiText>{def.meanings
                ? "Reports count your own reason under the one it counts as. Switch a reason off when you no longer want it; past records keep it."
                : "Switch a reason off when you no longer want it; past records keep it."}</UiText>
            </p>
          </div>

          {dirty && (
            <div className="ui-settings-footer" role="status">
              <p className={cn("flex min-w-0 flex-1 items-center gap-2 text-sm", problem ? "text-danger-fg" : "text-fg")}>
                <span className="ui-settings-dirty-dot" aria-hidden="true" />
                <UiText>{problem ?? "Unsaved changes"}</UiText>
              </p>
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" disabled={save.isPending} onClick={() => setDraft(null)}>Discard</Button>
                <Button type="button" size="sm" disabled={Boolean(problem)} loading={save.isPending} onClick={() => save.mutate()} data-testid="reasons-save">Save</Button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
