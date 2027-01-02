"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ORDER_STATUS_NAMES, STATUS_WORD_MAX, changedStatusWords, readStatusWords, statusWordProblems, type OrderStatus, type StatusWords } from "@clothing-brand/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { UiText } from "@/components/ui/ui-text";
import { describeApiError } from "@/lib/api-client";
import * as settingsApi from "@/lib/api/settings";
import { STATUS_REGISTRY, TONE_BADGE_VARIANT } from "@/lib/status";

const STATUSES = Object.keys(ORDER_STATUS_NAMES) as OrderStatus[];
const same = (a: StatusWords, b: StatusWords) => JSON.stringify(changedStatusWords(a)) === JSON.stringify(changedStatusWords(b));

/** Settings › Status names (docs/STATUS_NAMES.md): what the team calls each order status. */
export function StatusNamesPane() {
  const queryClient = useQueryClient();
  const settingsQ = useQuery({ queryKey: ["settings"], queryFn: settingsApi.getSettings });
  const saved = useMemo(() => readStatusWords(settingsQ.data?.settings.orderStatusWords), [settingsQ.data]);
  // null until something is typed: the page then shows what is saved.
  const [draft, setDraft] = useState<StatusWords | null>(null);
  const names = draft ?? saved;
  const dirty = draft !== null && !same(draft, saved);
  const problems = statusWordProblems(names);
  const blocked = Object.keys(problems).length > 0;

  const save = useMutation({
    mutationFn: (next: StatusWords) => settingsApi.updateSettings({ orderStatusWords: changedStatusWords(next) }),
    onSuccess: async ({ settings }) => {
      queryClient.setQueryData(["settings"], { settings });
      setDraft(null);
      toast.success("Saved. Your team reads these names from now on");
      // The names every page reads come with the signed-in person.
      await queryClient.invalidateQueries({ queryKey: ["current-admin"] });
    },
    onError: (err) => toast.error(describeApiError(err, "That couldn't be saved")),
  });

  if (settingsQ.isLoading) return <Skeleton className="h-96 w-full rounded-2xl" aria-busy="true" aria-label="Loading" />;
  if (settingsQ.isError || !settingsQ.data) return <ErrorState title="The names couldn't be loaded" onRetry={() => settingsQ.refetch()} variant="bordered" />;

  return (
    <section className="ui-settings-card" aria-labelledby="status-names-title" data-testid="status-names-pane">
      <h2 id="status-names-title" className="ui-settings-card-title"><UiText>Status names</UiText></h2>
      <p className="ui-settings-card-desc">
        <UiText>Use the words your team says, in any language. Only the name changes: stock, courier and accounts work as before, and customers keep seeing the built-in names.</UiText>
      </p>

      <ul className="mt-4 divide-y divide-line-subtle border-y border-line-subtle">
        {STATUSES.map((status) => {
          const { tone, meaning } = STATUS_REGISTRY.order[status];
          const clash = problems[status];
          const id = `status-name-${status}`;
          return (
            <li key={status} className="grid gap-2 py-3 sm:grid-cols-2 sm:items-center sm:gap-4">
              <div className="min-w-0">
                <label htmlFor={id}>
                  <Badge variant={TONE_BADGE_VARIANT[tone]}><UiText>{ORDER_STATUS_NAMES[status]}</UiText></Badge>
                </label>
                <p className="ui-field-hint mt-1" id={`${id}-hint`}>{meaning}</p>
              </div>
              <div className="min-w-0">
                <Input
                  id={id}
                  value={names[status] ?? ""}
                  placeholder={ORDER_STATUS_NAMES[status]}
                  maxLength={STATUS_WORD_MAX}
                  disabled={save.isPending}
                  aria-invalid={clash ? true : undefined}
                  aria-describedby={clash ? `${id}-error` : `${id}-hint`}
                  onChange={(e) => setDraft({ ...names, [status]: e.target.value })}
                />
                {clash && <p id={`${id}-error`} role="alert" className="ui-field-error"><UiText>{names[clash]?.trim() ? "Two statuses can't have the same name" : `“${ORDER_STATUS_NAMES[clash]}” is already the name of another status`}</UiText></p>}
              </div>
            </li>
          );
        })}
      </ul>

      {changedStatusWords(names) && (
        <Button type="button" variant="ghost" size="sm" className="mt-4" disabled={save.isPending} onClick={() => setDraft({})}>Back to the built-in names</Button>
      )}

      {dirty && (
        <div className="ui-settings-footer" role="status">
          <p className="flex min-w-0 flex-1 items-center gap-2 text-sm text-fg">
            <span className="ui-settings-dirty-dot" aria-hidden="true" />
            <UiText>Unsaved changes</UiText>
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" disabled={save.isPending} onClick={() => setDraft(null)}>Discard</Button>
            <Button type="button" size="sm" loading={save.isPending} disabled={blocked} onClick={() => save.mutate(names)} data-testid="status-names-save">Save</Button>
          </div>
        </div>
      )}
    </section>
  );
}
