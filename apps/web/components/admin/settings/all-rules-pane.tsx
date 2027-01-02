"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, ChevronRight, RotateCcw, SlidersHorizontal } from "lucide-react";
import type { StoreSettings, UpdateSettingsInput } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { SearchInput } from "@/components/ui/search-input";
import { Skeleton } from "@/components/ui/skeleton";
import { SegmentedControl } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { settingLabel } from "@/lib/admin/settings-fields";
import { RULE_PANES, RULE_PLACES, ruleRows, type RuleRow } from "@/lib/admin/all-rules";
import { SETTINGS_GROUPS } from "@/lib/admin/settings-map";
import { describeApiError } from "@/lib/api-client";
import * as settingsApi from "@/lib/api/settings";
import { formatStoreDate } from "@/lib/format";
import { SETTINGS_HISTORY_KEY } from "./history-pane";
import { UiText, useUiWords } from "@/components/ui/ui-text";

const OVERVIEW_KEY = ["settings-overview"] as const;
const PANE_NAME = new Map(SETTINGS_GROUPS.flatMap((g) => g.items).map((i) => [i.pane ?? i.id, i.label]));

/** Settings › All rules (docs/ALL_RULES.md): every rule on one page, its value now, what it was at first, who changed it, and putting it back. */
export function AllRulesPane({ onSaved }: { onSaved: (settings: StoreSettings) => void }) {
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirmDialog();
  const t = useUiWords();
  const settingsQ = useQuery({ queryKey: ["settings"], queryFn: settingsApi.getSettings });
  const overviewQ = useQuery({ queryKey: OVERVIEW_KEY, queryFn: settingsApi.getSettingsOverview });
  const [find, setFind] = useState("");
  const [show, setShow] = useState<"all" | "changed">("all");

  const putBack = useMutation({
    mutationFn: (row: RuleRow) => settingsApi.updateSettings({ [row.field]: overviewQ.data!.originals[row.field] } as UpdateSettingsInput),
    onSuccess: ({ settings }, row) => {
      onSaved(settings);
      void queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
      void queryClient.invalidateQueries({ queryKey: SETTINGS_HISTORY_KEY });
      toast.success(`${row.label} is ${row.original} again`);
    },
    onError: (err) => toast.error(describeApiError(err, "That couldn't be put back")),
  });

  async function askPutBack(row: RuleRow) {
    const ok = await confirm("It goes back to what a new store starts with. Settings history can undo this.", {
      title: `Put "${row.label}" back?`,
      confirmLabel: "Put back",
      tone: "default",
      details: (
        <p className="ui-inset flex flex-wrap items-center gap-1.5 px-3 py-2 text-sm text-fg-muted">
          <span><UiText>Now</UiText> {row.now}</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="font-medium text-fg">{row.original}</span>
        </p>
      ),
    });
    if (ok) putBack.mutate(row);
  }

  if (settingsQ.isLoading || overviewQ.isLoading) return <Skeleton className="h-96 w-full rounded-2xl" aria-busy="true" aria-label="Loading" />;
  if (!settingsQ.data || !overviewQ.data) {
    return <ErrorState title="The rules couldn't be loaded" onRetry={() => { void settingsQ.refetch(); void overviewQ.refetch(); }} variant="bordered" />;
  }

  const { originals, lastChange, places } = overviewQ.data;
  const all = ruleRows(settingsQ.data.settings, originals, t);
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const has = (...text: string[]) => words.every((w) => text.join(" ").toLowerCase().includes(w));
  const rows = all.filter((r) => (show === "all" || r.changed) && has(r.label, r.now, settingLabel(r.field), t(PANE_NAME.get(r.pane) ?? ""), PANE_NAME.get(r.pane) ?? ""));
  const lists = show === "all" ? RULE_PLACES.filter((p) => has(p.label, p.hint, t(p.label), t(p.hint))) : [];
  const by = (last?: { by: string | null; at: string }) => (last ? `${last.by ?? "System"}, ${formatStoreDate(last.at)}` : null);

  return (
    <div className="space-y-5" data-testid="all-rules">
      {dialog}
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput value={find} onChange={setFind} placeholder="Find a rule" wrapperClassName="w-full sm:w-72" />
        <SegmentedControl
          aria-label="Which rules"
          value={show}
          onChange={setShow}
          options={[
            { value: "all", label: "All" },
            { value: "changed", label: `Changed (${all.filter((r) => r.changed).length})`, testId: "rules-changed" },
          ]}
        />
      </div>

      {rows.length === 0 && lists.length === 0 && (
        <EmptyState
          icon={SlidersHorizontal}
          variant="bordered"
          title={words.length ? "No rule like that" : "Nothing is changed"}
          description={words.length ? "Try another word, or look under All." : "Every rule is as it was when the store started."}
        />
      )}

      {RULE_PANES.map((pane) => {
        const mine = rows.filter((r) => r.pane === pane);
        if (!mine.length) return null;
        return (
          <section key={pane} className="ui-settings-card" aria-labelledby={`rules-${pane}`}>
            <h2 id={`rules-${pane}`} className="ui-settings-card-title"><UiText>{PANE_NAME.get(pane)}</UiText></h2>
            <ul className="mt-3 divide-y divide-line-subtle">
              {mine.map((r) => {
                const last = by(lastChange[r.field]);
                return (
                  <li key={r.field} className="flex items-center gap-2 py-1" data-testid={`rule-${r.field}`}>
                    <Link href={r.href} className="-mx-2 flex min-h-11 min-w-0 flex-1 flex-col justify-center gap-x-4 rounded-lg px-2 py-1.5 hover:bg-surface-hover sm:flex-row sm:items-center sm:justify-between">
                      <span className="min-w-0 sm:flex-1">
                        <span className="block text-sm text-fg">{r.label}</span>
                        {r.changed && (
                          <span className="block text-xs text-fg-subtle">
                            <UiText>At first:</UiText> {r.original}{last && <> · <UiText>Changed by</UiText> {last}</>}
                          </span>
                        )}
                      </span>
                      <span className={r.changed ? "break-words text-sm font-semibold text-fg sm:max-w-[50%] sm:text-right" : "break-words text-sm text-fg-muted sm:max-w-[50%] sm:text-right"}>{r.now}</span>
                    </Link>
                    <div className="flex w-10 shrink-0 justify-end sm:w-28">
                      {r.canPutBack ? (
                        <Button type="button" variant="ghost" size="sm" disabled={putBack.isPending} onClick={() => askPutBack(r)} aria-label={`Put ${r.label} back`}>
                          <RotateCcw className="h-4 w-4" aria-hidden="true" />
                          <span className="max-sm:hidden"><UiText>Put back</UiText></span>
                        </Button>
                      ) : (
                        <ChevronRight className="mr-2 h-4 w-4 text-fg-subtle" aria-hidden="true" />
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {lists.length > 0 && (
        <section className="ui-settings-card" aria-labelledby="rules-lists">
          <h2 id="rules-lists" className="ui-settings-card-title"><UiText>On their own pages</UiText></h2>
          <p className="ui-settings-card-desc"><UiText>Each keeps its own history there.</UiText></p>
          <ul className="mt-3 divide-y divide-line-subtle">
            {lists.map((p) => (
              <li key={p.scope} className="py-1">
                <Link href={p.href} className="-mx-2 flex min-h-11 items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-surface-hover">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-fg"><UiText>{p.label}</UiText></span>
                    <span className="block text-xs text-fg-subtle"><UiText>{p.hint}</UiText></span>
                  </span>
                  <span className="shrink-0 text-right text-xs text-fg-muted max-sm:hidden">{places[p.scope] ? <><UiText>Changed by</UiText> {by(places[p.scope])}</> : <UiText>Not changed yet</UiText>}</span>
                  <ChevronRight className="mr-2 h-4 w-4 shrink-0 text-fg-subtle" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
