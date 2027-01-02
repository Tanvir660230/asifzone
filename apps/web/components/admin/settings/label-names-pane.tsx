"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Plus, X } from "lucide-react";
import { LABEL_WORDING_DEFAULT_TITLE, LABEL_WORDING_MAX_RULES, labelColour, labelWordingRuleFor, readLabelWording, type LabelWording, type LabelWordingPart, type StoreSettings } from "@clothing-brand/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { describeApiError } from "@/lib/api-client";
import * as productsApi from "@/lib/api/products";
import * as settingsApi from "@/lib/api/settings";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

interface Row {
  key: number;
  part: LabelWordingPart;
  find: string;
  show: string;
}

const PREVIEW_LIMIT = 100;

function toRows(wording: LabelWording): Row[] {
  return wording.rules.map((rule, i) => ({ key: i, part: rule.part, find: rule.find, show: rule.show }));
}

/** The rows as they would be saved: blank rows dropped, text trimmed. */
function toWording(on: boolean, title: string, rows: Row[]): LabelWording {
  return {
    on,
    ...(title.trim() ? { title: title.trim() } : {}),
    rules: rows.map((r) => ({ part: r.part, find: r.find.trim(), show: r.show.trim() })).filter((r) => r.find || r.show),
  };
}

function same(a: LabelWording, b: LabelWording): boolean {
  return (
    a.on === b.on &&
    (a.title ?? "") === (b.title ?? "") &&
    a.rules.length === b.rules.length &&
    a.rules.every((r, i) => r.part === b.rules[i]!.part && r.find === b.rules[i]!.find && r.show === b.rules[i]!.show)
  );
}

/** One line of a shipping label, as the packer reads it: the piece count boxed, then the name, size and colour. */
function LabelLine({ name, variant }: { name: string; variant: string }) {
  return (
    <p lang="bn" className="flex items-center gap-2 rounded-lg border border-fg bg-surface px-3 py-2 text-sm leading-snug text-fg">
      <span className="shrink-0 rounded-md border-[1.5px] border-fg px-1.5 py-0.5 text-xs font-bold tabular-nums leading-none"><UiText>1 pc</UiText></span>
      <span className="min-w-0">
        <span className="font-medium">{name}</span>
        {variant && <span className="font-semibold"> · {variant}</span>}
      </span>
    </p>
  );
}

export function LabelNamesPane() {
  const queryClient = useQueryClient();
  const settingsQ = useQuery({ queryKey: ["settings"], queryFn: settingsApi.getSettings });
  const productsQ = useQuery({
    queryKey: ["label-names-products"],
    queryFn: ({ signal }) => productsApi.listProducts({ pageSize: PREVIEW_LIMIT, sort: "name" }, { signal }),
  });

  const saved = useMemo(() => readLabelWording(settingsQ.data?.settings.labelWording), [settingsQ.data]);
  // null until the person changes something: the page then shows what is saved.
  const [draft, setDraft] = useState<{ on: boolean; title: string; rows: Row[] } | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const nextKey = useRef(1000);
  const focusKey = useRef<number | null>(null);

  const on = draft?.on ?? saved.on;
  const title = draft?.title ?? saved.title ?? "";
  const rows = draft?.rows ?? toRows(saved);
  const current = toWording(on, title, rows);
  const dirty = draft !== null && !same(current, saved);
  const halfFilled = (r: Row) => Boolean(r.find.trim()) !== Boolean(r.show.trim());
  const invalid = rows.some(halfFilled);

  const edit = (next: { on?: boolean; title?: string; rows?: Row[] }) => setDraft({ on: next.on ?? on, title: next.title ?? title, rows: next.rows ?? rows });
  const addRow = (find = "") => {
    const key = nextKey.current++;
    focusKey.current = key;
    edit({ rows: [...rows, { key, part: "name", find, show: "" }] });
  };

  const save = useMutation({
    mutationFn: (wording: LabelWording) => settingsApi.updateSettings({ labelWording: wording }),
    onSuccess: ({ settings }: { settings: StoreSettings }) => {
      queryClient.setQueryData(["settings"], { settings });
      setDraft(null);
      setShowErrors(false);
      toast.success(readLabelWording(settings.labelWording).on ? "Saved. Pick your words on the print page when you need them" : "Saved. The print page no longer offers your words");
    },
    onError: (err) => toast.error(describeApiError(err, "That couldn't be saved")),
  });

  const submit = () => {
    if (invalid) {
      setShowErrors(true);
      return;
    }
    save.mutate(current);
  };

  if (settingsQ.isLoading) {
    return (
      <div className="ui-settings-card space-y-4" aria-busy="true">
        <Skeleton className="h-5 w-64" />
        <Skeleton className="h-11 w-full rounded-xl" />
        <Skeleton className="h-11 w-full rounded-xl" />
        <Skeleton className="h-24 w-full rounded-xl" />
      </div>
    );
  }
  if (settingsQ.isError || !settingsQ.data) return <ErrorState title="Label names couldn't be loaded" onRetry={() => settingsQ.refetch()} variant="bordered" />;

  // One line per product name: variants of a product share its name, so they print the same words.
  const names = [...new Set((productsQ.data?.items ?? []).map((p) => p.name))];
  // What a label prints once the words are picked on the print page (so the preview ignores the switch).
  const picked: LabelWording = { ...current, on: true };
  const preview = names.map((name) => ({ name, rule: labelWordingRuleFor(name, picked, "name") }));
  const sampleColour = rows.find((r) => r.part === "colour" && r.find.trim())?.find.trim() ?? "Black";
  const matched = preview.filter((p) => p.rule).length;
  const sample = preview.find((p) => p.rule) ?? preview[0];

  return (
    <div className="space-y-5" data-testid="label-names-pane">
      <section className="ui-settings-card" aria-labelledby="label-names-title">
        <div className="ui-settings-card-head">
          <div>
            <h2 id="label-names-title" className="ui-settings-card-title"><UiText>Your own words on shipping labels</UiText></h2>
            <p className="ui-settings-card-desc">
              <UiText>Short names and colours the packer or supplier knows, in any language. Labels print the shop&apos;s names unless you pick your words on the print page. Orders, invoices and the website always keep the real name.</UiText>
            </p>
          </div>
          <Switch checked={on} onChange={(next) => edit({ on: next })} disabled={save.isPending} aria-label="Offer your own words on the print page" />
        </div>

        <div className={cn("space-y-3 transition-opacity duration-fast", !on && "opacity-60")}>
          <div className="max-w-xs">
            <label htmlFor="label-words-title" className="mb-1 block text-xs font-medium text-fg-muted"><UiText>What the print page calls this choice</UiText></label>
            <Input id="label-words-title" lang="bn" value={title} maxLength={20} placeholder={LABEL_WORDING_DEFAULT_TITLE} autoComplete="off" onChange={(e) => edit({ title: e.target.value })} data-testid="label-words-title" />
          </div>

          {rows.length > 0 && (
            <div className="hidden grid-cols-[8.5rem_minmax(0,1fr)_1.25rem_minmax(0,1fr)_2.25rem] gap-x-3 text-xs font-medium text-fg-muted sm:grid" aria-hidden="true">
              <span><UiText>Part of the label</UiText></span>
              <span><UiText>When it has</UiText></span>
              <span />
              <span><UiText>The label says</UiText></span>
              <span />
            </div>
          )}

          {rows.length === 0 ? (
            <p className="ui-inset border-dashed px-4 py-6 text-center text-sm text-fg-muted">
              <UiText>No words yet. Add one for each kind of product, for example &ldquo;Full-Sleeve Jacket&rdquo; prints as &ldquo;জ্যাকেট (ফুল হাতা)&rdquo;.</UiText>
            </p>
          ) : (
            <ul className="space-y-3 sm:space-y-2">
              {rows.map((row, i) => {
                const bad = showErrors && halfFilled(row);
                const set = (patch: Partial<Row>) => edit({ rows: rows.map((r) => (r.key === row.key ? { ...r, ...patch } : r)) });
                return (
                  <li key={row.key} className="grid grid-cols-[minmax(0,1fr)_2.25rem] items-center gap-x-2 gap-y-1.5 max-sm:ui-inset max-sm:p-3 sm:grid-cols-[8.5rem_minmax(0,1fr)_1.25rem_minmax(0,1fr)_2.25rem] sm:gap-x-3">
                    <div className="min-w-0">
                      <label htmlFor={`label-part-${row.key}`} className="mb-1 block text-xs font-medium text-fg-muted sm:sr-only"><UiText>Part of the label</UiText></label>
                      <Select id={`label-part-${row.key}`} value={row.part} onChange={(e) => set({ part: e.target.value as LabelWordingPart })} data-testid={`label-part-${i}`}>
                        <option value="name"><UiText>Product name</UiText></option>
                        <option value="colour"><UiText>Colour</UiText></option>
                      </Select>
                    </div>
                    <IconButton type="button" size="md" variant="ghost" aria-label={`Remove the words for ${row.find.trim() || "this row"}`} className="row-span-3 self-start sm:order-last sm:row-span-1 sm:self-center" onClick={() => edit({ rows: rows.filter((r) => r.key !== row.key) })}>
                      <X className="h-4 w-4" aria-hidden="true" />
                    </IconButton>
                    <div className="min-w-0">
                      <label htmlFor={`label-find-${row.key}`} className="mb-1 block text-xs font-medium text-fg-muted sm:sr-only"><UiText>When it has</UiText></label>
                      <Input
                        id={`label-find-${row.key}`}
                        value={row.find}
                        maxLength={80}
                        placeholder={row.part === "colour" ? "Dark Ash" : "Full-Sleeve Jacket"}
                        autoComplete="off"
                        aria-invalid={bad && !row.find.trim() ? true : undefined}
                        ref={(el) => {
                          if (el && focusKey.current === row.key && !row.find) {
                            focusKey.current = null;
                            el.focus();
                          }
                        }}
                        onChange={(e) => set({ find: e.target.value })}
                        data-testid={`label-find-${i}`}
                      />
                    </div>
                    <ArrowRight className="hidden h-4 w-4 text-fg-subtle sm:block" aria-hidden="true" />
                    <div className="min-w-0">
                      <label htmlFor={`label-show-${row.key}`} className="mb-1 block text-xs font-medium text-fg-muted sm:sr-only"><UiText>The label says</UiText></label>
                      <Input
                        id={`label-show-${row.key}`}
                        lang="bn"
                        value={row.show}
                        maxLength={60}
                        placeholder={row.part === "colour" ? "সুরমা" : "জ্যাকেট (ফুল হাতা)"}
                        autoComplete="off"
                        aria-invalid={bad && !row.show.trim() ? true : undefined}
                        ref={(el) => {
                          if (el && focusKey.current === row.key && row.find) {
                            focusKey.current = null;
                            el.focus();
                          }
                        }}
                        onChange={(e) => set({ show: e.target.value })}
                        data-testid={`label-show-${i}`}
                      />
                    </div>
                    {bad && <p className="col-span-full text-xs text-danger-fg" role="alert"><UiText>Fill in both boxes, or remove this row.</UiText></p>}
                  </li>
                );
              })}
            </ul>
          )}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Button type="button" variant="outline" size="sm" disabled={rows.length >= LABEL_WORDING_MAX_RULES || save.isPending} onClick={() => addRow()} data-testid="label-add">
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add words
            </Button>
            <p className="text-xs text-fg-subtle"><UiText>Capital and small letters are treated the same. When two match, the longer one wins.</UiText></p>
          </div>
        </div>

        {dirty && (
          <div className="ui-settings-footer" role="status">
            <p className="flex min-w-0 flex-1 items-center gap-2 text-sm text-fg">
              <span className="ui-settings-dirty-dot" aria-hidden="true" />
              <UiText>Used from the next label you print with your words picked. Labels already printed stay as they are.</UiText>
            </p>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" disabled={save.isPending} onClick={() => { setDraft(null); setShowErrors(false); }}>Cancel</Button>
              <Button type="button" size="sm" loading={save.isPending} onClick={submit} data-testid="label-names-save">Save</Button>
            </div>
          </div>
        )}
      </section>

      <section className="ui-settings-card" aria-labelledby="label-names-preview">
        <div className="ui-settings-card-head">
          <div>
            <h2 id="label-names-preview" className="ui-settings-card-title"><UiText>What your labels will print</UiText></h2>
            <p className="ui-settings-card-desc">
              <UiText>{productsQ.data && names.length > 0
                ? on
                  ? `With your words picked on the print page, ${matched} of ${names.length} product${names.length === 1 ? "" : "s"} print them${dirty ? " once you save" : ""}.`
                  : "Your words are switched off, so the print page does not offer them."
                : "Each product beside the words its label will carry."}</UiText>
            </p>
          </div>
          <Link href="/admin/orders" className="text-sm font-medium text-accent underline-offset-4 hover:underline"><UiText>Print labels from Orders</UiText></Link>
        </div>

        {productsQ.isLoading ? (
          <div className="space-y-2" aria-busy="true">
            <Skeleton className="h-10 w-full rounded-lg" />
            <Skeleton className="h-10 w-full rounded-lg" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
        ) : productsQ.isError ? (
          <ErrorState title="Your products couldn't be loaded" onRetry={() => productsQ.refetch()} variant="bordered" />
        ) : names.length === 0 ? (
          <p className="text-sm text-fg-muted"><UiText>There are no products yet. Once you add some, each one shows here with the words its label will carry.</UiText></p>
        ) : (
          <>
            {sample && (
              <div className="mb-5 max-w-md">
                <p className="mb-1.5 text-xs font-medium text-fg-muted"><UiText>On the label</UiText></p>
                <LabelLine name={sample.rule?.show ?? sample.name} variant={`L, ${labelColour(sampleColour, picked)}`} />
              </div>
            )}
            <ul className="divide-y divide-line-subtle border-y border-line-subtle">
              {preview.map(({ name, rule }) => (
                <li key={name} className="grid grid-cols-1 items-center gap-x-3 gap-y-1 py-2.5 sm:grid-cols-[minmax(0,1fr)_1.25rem_minmax(0,1fr)]">
                  <span className="min-w-0 truncate text-sm text-fg-muted" title={name}>{name}</span>
                  <ArrowRight className="hidden h-4 w-4 text-fg-subtle sm:block" aria-hidden="true" />
                  {rule ? (
                    <span lang="bn" className="min-w-0 text-sm font-medium text-fg">{rule.show}</span>
                  ) : (
                    <span className="flex min-w-0 flex-wrap items-center gap-2">
                      <Badge variant="neutral"><UiText>Prints as it is</UiText></Badge>
                      {rows.length < LABEL_WORDING_MAX_RULES && (
                        <button type="button" className="text-xs font-medium text-accent underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40" onClick={() => addRow(name)}>
                          <UiText>Add words for it</UiText>
                        </button>
                      )}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {(productsQ.data?.total ?? 0) > names.length && productsQ.data!.items.length >= PREVIEW_LIMIT && (
              <p className="mt-3 text-xs text-fg-subtle"><UiText>Showing the first {PREVIEW_LIMIT} products. Your words apply to all of them.</UiText></p>
            )}
          </>
        )}
      </section>
    </div>
  );
}
