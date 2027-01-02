"use client";

import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { OWN_TAG_COLOURS, OWN_TAG_NAME_MAX, OWN_TAGS_MAX, mergeOwnTags, type OwnTag, type OwnTagColour, type OwnTagList, type OwnTagUse } from "@clothing-brand/shared";
import { OWN_TAG_DOT } from "@/components/admin/own-tags/own-tag-chips";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { OWN_TAGS_KEY } from "@/hooks/use-own-tags";
import { describeApiError } from "@/lib/api-client";
import { getOwnTags, listOwnTagHistory, restoreOwnTagRevision, saveOwnTags } from "@/lib/api/own-tags";
import { cn } from "@/lib/utils";
import { ChangeHistory } from "./change-history";
import { UiText } from "@/components/ui/ui-text";

const COLOUR_LABEL: Record<OwnTagColour, string> = { grey: "Grey", blue: "Blue", green: "Green", amber: "Amber", red: "Red" };
const USE_LABEL: Record<OwnTagUse, string> = { both: "Both", orders: "Orders", customers: "Customers" };
/** To start from; nothing is saved until the owner saves. */
const IDEAS: ReadonlyArray<Pick<OwnTag, "name" | "colour" | "usedOn">> = [
  { name: "Gift", colour: "green", usedOn: "orders" },
  { name: "Urgent", colour: "amber", usedOn: "orders" },
  { name: "Call before sending", colour: "red", usedOn: "both" },
  { name: "Wholesale", colour: "blue", usedOn: "customers" },
];
const newId = () => `own_${Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("")}`;

/** Settings › Tags (docs/OWN_TAGS.md): the store's own tags: name, colour, where each is used, order, on or off. */
export function TagsPane() {
  const query = useQuery({ queryKey: OWN_TAGS_KEY, queryFn: getOwnTags });
  if (query.isLoading) return <Skeleton className="h-64 w-full rounded-2xl" aria-busy="true" aria-label="Loading" />;
  if (!query.data) return <ErrorState title="The tags couldn't be loaded" onRetry={() => query.refetch()} variant="bordered" />;
  return (
    <div data-testid="tags-pane">
      <TagsCard saved={query.data} />
      <ChangeHistory
        queryKey={[...OWN_TAGS_KEY, "history"]}
        invalidate={OWN_TAGS_KEY}
        load={listOwnTagHistory}
        restore={restoreOwnTagRevision}
        label={() => "Tags"}
        format={(_, value) => (Array.isArray(value) ? (value as unknown as OwnTag[]) : []).filter((t) => !t.hidden).map((t) => t.name).join(", ") || "None"}
        title={() => "Tags"}
        empty="No changes yet. When anyone changes the tags, it shows here and can be put back."
        testId="tags-history"
      />
    </div>
  );
}

function TagsCard({ saved }: { saved: OwnTagList }) {
  const queryClient = useQueryClient();
  const focusId = useRef<string | null>(null);
  // null until something is changed: the card then shows what is saved.
  const [draft, setDraft] = useState<OwnTag[] | null>(null);
  const tags = draft ?? saved.tags;
  const savedIds = new Set(saved.tags.map((t) => t.id));
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved.tags);
  const merged = dirty ? mergeOwnTags(saved.tags, tags) : null;
  const problem = dirty && tags.some((t) => t.name.trim().length < 2) ? "Write each tag in at least 2 letters" : merged && "problem" in merged ? merged.problem : null;
  const ideas = IDEAS.filter((i) => !tags.some((t) => t.name.trim().toLowerCase() === i.name.toLowerCase()));

  const set = (id: string, patch: Partial<OwnTag>) => setDraft(tags.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const move = (i: number, by: -1 | 1) => {
    const next = [...tags];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    setDraft(next);
  };
  const add = (from?: (typeof IDEAS)[number]) => {
    const id = newId();
    if (!from) focusId.current = id;
    setDraft([...tags, { id, name: "", colour: OWN_TAG_COLOURS[tags.length % OWN_TAG_COLOURS.length]!, usedOn: "both", hidden: false, ...from }]);
  };

  const save = useMutation({
    mutationFn: () => saveOwnTags({ tags: tags.map((t) => ({ ...t, name: t.name.trim() })), version: saved.version }),
    onSuccess: (data) => {
      queryClient.setQueryData(OWN_TAGS_KEY, data);
      void queryClient.invalidateQueries({ queryKey: [...OWN_TAGS_KEY, "history"] });
      // Names and colours also show on the rows that carry them.
      for (const key of ["admin-orders", "admin-order", "admin-customers", "admin-customer"]) void queryClient.invalidateQueries({ queryKey: [key] });
      setDraft(null);
      toast.success("Tags saved");
    },
    onError: (err) => toast.error(describeApiError(err, "That couldn't be saved")),
  });

  return (
    <section className="ui-settings-card" aria-labelledby="own-tags-title">
      <h2 id="own-tags-title" className="ui-settings-card-title"><UiText>Your tags</UiText></h2>
      <p className="ui-settings-card-desc"><UiText>Put them on orders and customers, then filter the list by one. Customers never see them.</UiText></p>

      {tags.length > 0 && (
        <ul className="mt-4 divide-y divide-line-subtle border-y border-line-subtle">
          {tags.map((t, i) => {
            const name = t.name.trim() || "this tag";
            return (
              <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 lg:grid lg:grid-cols-[auto_minmax(0,1fr)_8rem_9rem_auto]" data-testid="tag-row">
                <div className="flex gap-1 max-lg:order-2">
                  <IconButton type="button" aria-label={`Move ${name} up`} disabled={i === 0 || save.isPending} onClick={() => move(i, -1)}>
                    <ArrowUp className="h-4 w-4" aria-hidden="true" />
                  </IconButton>
                  <IconButton type="button" aria-label={`Move ${name} down`} disabled={i === tags.length - 1 || save.isPending} onClick={() => move(i, 1)}>
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  </IconButton>
                </div>
                <Input
                  aria-label="Tag name"
                  value={t.name}
                  maxLength={OWN_TAG_NAME_MAX}
                  autoComplete="off"
                  placeholder="Short, such as Gift"
                  className={cn("max-lg:order-1 max-lg:w-auto max-lg:min-w-0 max-lg:flex-1 max-lg:basis-[55%]", t.hidden && "text-fg-muted")}
                  ref={(el) => {
                    if (el && focusId.current === t.id) {
                      focusId.current = null;
                      el.focus();
                    }
                  }}
                  onChange={(e) => set(t.id, { name: e.target.value })}
                />
                <div className="flex min-w-0 gap-2 max-lg:order-3 max-lg:flex-1 max-lg:basis-[55%] lg:contents">
                  {/* On a phone the dot alone shows the colour; its name is in the list that opens. */}
                  <span className="relative min-w-0 max-lg:w-[4.25rem] max-lg:shrink-0">
                    <span className={cn("pointer-events-none absolute left-3 top-1/2 z-[1] h-2.5 w-2.5 -translate-y-1/2 rounded-full", OWN_TAG_DOT[t.colour])} aria-hidden="true" />
                    <Select aria-label={`Colour of ${name}`} className="pl-8 max-lg:text-transparent" value={t.colour} onChange={(e) => set(t.id, { colour: e.target.value as OwnTagColour })}>
                      {OWN_TAG_COLOURS.map((c) => (
                        <option key={c} value={c} className="text-fg">{COLOUR_LABEL[c]}</option>
                      ))}
                    </Select>
                  </span>
                  <span className="min-w-0 max-lg:flex-1">
                    <Select aria-label={`Where ${name} is used`} value={t.usedOn} onChange={(e) => set(t.id, { usedOn: e.target.value as OwnTagUse })}>
                      {Object.entries(USE_LABEL).map(([value, label]) => (
                        <option key={value} value={value}><UiText>{label}</UiText></option>
                      ))}
                    </Select>
                  </span>
                </div>
                <div className="flex min-w-11 justify-end max-lg:order-4">
                  {savedIds.has(t.id) ? (
                    <Switch checked={!t.hidden} disabled={save.isPending} onChange={(on) => set(t.id, { hidden: !on })} aria-label={`Offer ${name}`} />
                  ) : (
                    <IconButton type="button" aria-label={`Remove ${name}`} onClick={() => setDraft(tags.filter((x) => x.id !== t.id))}>
                      <X className="h-4 w-4" aria-hidden="true" />
                    </IconButton>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={tags.length >= OWN_TAGS_MAX || save.isPending} onClick={() => add()} data-testid="tag-add">
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add a tag
        </Button>
        {tags.length < 4 &&
          ideas.map((idea) => (
            <Button key={idea.name} type="button" variant="ghost" size="sm" onClick={() => add(idea)}>
              <span className={cn("h-2 w-2 rounded-full", OWN_TAG_DOT[idea.colour])} aria-hidden="true" />
              {idea.name}
            </Button>
          ))}
      </div>
      {saved.tags.length > 0 && <p className="mt-3 text-xs text-fg-subtle"><UiText>Switch a tag off when you no longer want it. Orders and customers that have it keep it.</UiText></p>}

      {dirty && (
        <div className="ui-settings-footer" role="status">
          <p className={cn("flex min-w-0 flex-1 items-center gap-2 text-sm", problem ? "text-danger-fg" : "text-fg")}>
            <span className="ui-settings-dirty-dot" aria-hidden="true" />
            <UiText>{problem ?? "Unsaved changes"}</UiText>
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" disabled={save.isPending} onClick={() => setDraft(null)}>Discard</Button>
            <Button type="button" size="sm" disabled={Boolean(problem)} loading={save.isPending} onClick={() => save.mutate()} data-testid="tags-save">Save</Button>
          </div>
        </div>
      )}
    </section>
  );
}
