"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp } from "lucide-react";
import { NEW_ORDER_DEFAULTS, NEW_ORDER_PARTS, NEW_ORDER_PART_CHOICES, changedNewOrderForm, readNewOrderForm, type NewOrderForm, type NewOrderPart, type NewOrderPartState } from "@clothing-brand/shared";
import { Button, buttonVariants } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { NEW_ORDER_CARD_NAMES, NEW_ORDER_PART_NAMES, NEW_ORDER_STATE_NAMES } from "@/lib/admin/new-order-form";
import { describeApiError } from "@/lib/api-client";
import * as settingsApi from "@/lib/api/settings";
import { UiText } from "@/components/ui/ui-text";

const same = (a: NewOrderForm, b: NewOrderForm) => JSON.stringify(changedNewOrderForm(a)) === JSON.stringify(changedNewOrderForm(b));

/** Settings › New order form (docs/NEW_ORDER_FORM.md): which optional parts New order has, and the order of its cards. */
export function NewOrderPane() {
  const queryClient = useQueryClient();
  const settingsQ = useQuery({ queryKey: ["settings"], queryFn: settingsApi.getSettings });
  const saved = useMemo(() => readNewOrderForm(settingsQ.data?.settings.newOrderForm), [settingsQ.data]);
  // null until something is changed: the page then shows what is saved.
  const [draft, setDraft] = useState<NewOrderForm | null>(null);
  const form = draft ?? saved;
  const dirty = draft !== null && !same(draft, saved);

  const save = useMutation({
    mutationFn: (next: NewOrderForm) => settingsApi.updateSettings({ newOrderForm: changedNewOrderForm(next) }),
    onSuccess: ({ settings }) => {
      queryClient.setQueryData(["settings"], { settings });
      setDraft(null);
      toast.success("Saved. New order looks like this from now on");
    },
    onError: (err) => toast.error(describeApiError(err, "That couldn't be saved")),
  });

  if (settingsQ.isLoading) return <Skeleton className="h-96 w-full rounded-2xl" aria-busy="true" aria-label="Loading" />;
  if (settingsQ.isError || !settingsQ.data) return <ErrorState title="The form couldn't be loaded" onRetry={() => settingsQ.refetch()} variant="bordered" />;

  const setPart = (part: NewOrderPart, state: NewOrderPartState) => setDraft({ ...form, parts: { ...form.parts, [part]: state } });
  const move = (i: number, by: 1 | -1) => {
    const cards = [...form.cards];
    [cards[i], cards[i + by]] = [cards[i + by]!, cards[i]!];
    setDraft({ ...form, cards });
  };

  return (
    <section className="ui-settings-card" aria-labelledby="new-order-form-title" data-testid="new-order-pane">
      <h2 id="new-order-form-title" className="ui-settings-card-title"><UiText>New order form</UiText></h2>
      <p className="ui-settings-card-desc">
        <UiText>What staff see when they enter an order. The phone, name, address and items are always there. Something already filled in, such as an email from an incomplete order, still shows.</UiText>
      </p>

      <h3 className="ui-subheading mt-6"><UiText>Optional parts</UiText></h3>
      <ul className="mt-2 divide-y divide-line-subtle border-y border-line-subtle">
        {NEW_ORDER_PARTS.map((part) => {
          const { label, hint } = NEW_ORDER_PART_NAMES[part];
          return (
            <li key={part} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <div className="min-w-0">
                <label htmlFor={`new-order-${part}`} className="text-sm font-medium text-fg"><UiText>{label}</UiText></label>
                {hint && <p className="ui-field-hint"><UiText>{hint}</UiText></p>}
              </div>
              <div className="shrink-0 sm:w-44">
                <Select id={`new-order-${part}`} value={form.parts[part]} disabled={save.isPending} onChange={(e) => setPart(part, e.target.value as NewOrderPartState)}>
                  {NEW_ORDER_PART_CHOICES[part].map((state) => (
                    <option key={state} value={state}><UiText>{NEW_ORDER_STATE_NAMES[state]}</UiText></option>
                  ))}
                </Select>
              </div>
            </li>
          );
        })}
      </ul>

      <h3 className="ui-subheading mt-6"><UiText>Top to bottom</UiText></h3>
      <p className="ui-field-hint"><UiText>Put first what you ask first.</UiText></p>
      <ol className="mt-2 divide-y divide-line-subtle border-y border-line-subtle" data-testid="new-order-cards">
        {form.cards.map((card, i) => {
          const name = NEW_ORDER_CARD_NAMES[card];
          return (
            <li key={card} className="flex items-center gap-3 py-2">
              <span className="w-5 text-sm tabular-nums text-fg-subtle" aria-hidden="true">{i + 1}</span>
              <span className="min-w-0 flex-1 text-sm font-medium text-fg">
                <UiText>{name}</UiText>
                {card === "own" && <Link href="/admin/settings?pane=fields" className="ml-2 font-medium text-accent underline-offset-4 hover:underline"><UiText>Choose them</UiText></Link>}
              </span>
              <IconButton type="button" aria-label={`Move ${name} up`} disabled={i === 0 || save.isPending} onClick={() => move(i, -1)}>
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
              </IconButton>
              <IconButton type="button" aria-label={`Move ${name} down`} disabled={i === form.cards.length - 1 || save.isPending} onClick={() => move(i, 1)}>
                <ArrowDown className="h-4 w-4" aria-hidden="true" />
              </IconButton>
            </li>
          );
        })}
      </ol>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Link href="/admin/orders/new" className={buttonVariants({ variant: "outline", size: "sm" })}><UiText>Open New order</UiText></Link>
        {changedNewOrderForm(form) && (
          <Button type="button" variant="ghost" size="sm" disabled={save.isPending} onClick={() => setDraft(NEW_ORDER_DEFAULTS)}>Back to the built-in form</Button>
        )}
      </div>

      {dirty && (
        <div className="ui-settings-footer" role="status">
          <p className="flex min-w-0 flex-1 items-center gap-2 text-sm text-fg">
            <span className="ui-settings-dirty-dot" aria-hidden="true" />
            <UiText>Unsaved changes</UiText>
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" disabled={save.isPending} onClick={() => setDraft(null)}>Discard</Button>
            <Button type="button" size="sm" loading={save.isPending} onClick={() => save.mutate(form)} data-testid="new-order-form-save">Save</Button>
          </div>
        </div>
      )}
    </section>
  );
}
