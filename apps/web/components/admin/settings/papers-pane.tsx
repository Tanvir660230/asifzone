"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PAPER_DEFAULTS, PAPER_KINDS, PAPER_NOTE_MAX, changedPaperDesigns, readPaperDesigns, type PaperDesign, type PaperDesigns, type PaperKind, type StoreSettings } from "@clothing-brand/shared";
import { PAPER_OPTIONS, type Paper } from "@/components/admin/documents/document";
import { storeAddress } from "@/components/orders/invoice-document";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { SegmentedControl } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { PAPER_NAMES } from "@/lib/admin/papers";
import { describeApiError } from "@/lib/api-client";
import * as settingsApi from "@/lib/api/settings";
import { PaperExample } from "./paper-example";
import { UiText } from "@/components/ui/ui-text";

type Part = "logo" | "contact" | "address" | "codes" | "signatures";

const same = (a: PaperDesigns, b: PaperDesigns) => JSON.stringify(changedPaperDesigns(a)) === JSON.stringify(changedPaperDesigns(b));

/** Settings › Papers (docs/PAPERS.md): the look of each printed paper, with an example that follows every change. */
export function PapersPane() {
  const queryClient = useQueryClient();
  const settingsQ = useQuery({ queryKey: ["settings"], queryFn: settingsApi.getSettings });
  const saved = useMemo(() => readPaperDesigns(settingsQ.data?.settings.paperDesign), [settingsQ.data]);
  const [kind, setKind] = useState<PaperKind>("invoice");
  // null until something is changed: the page then shows what is saved.
  const [draft, setDraft] = useState<PaperDesigns | null>(null);
  const designs = draft ?? saved;
  const design = designs[kind];
  const dirty = draft !== null && !same(draft, saved);
  const builtIn = !changedPaperDesigns(designs)?.[kind];

  const set = (patch: Partial<PaperDesign>) => setDraft({ ...designs, [kind]: { ...design, ...patch } });

  const save = useMutation({
    mutationFn: (next: PaperDesigns) => settingsApi.updateSettings({ paperDesign: changedPaperDesigns(next) }),
    onSuccess: ({ settings }: { settings: StoreSettings }) => {
      queryClient.setQueryData(["settings"], { settings });
      setDraft(null);
      toast.success("Saved. The next paper you print looks like this");
    },
    onError: (err) => toast.error(describeApiError(err, "That couldn't be saved")),
  });

  if (settingsQ.isLoading) {
    return (
      <div className="ui-settings-card space-y-4" aria-busy="true">
        <Skeleton className="h-5 w-64" />
        <Skeleton className="h-11 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }
  if (settingsQ.isError || !settingsQ.data) return <ErrorState title="Your papers couldn't be loaded" onRetry={() => settingsQ.refetch()} variant="bordered" />;

  const store = settingsQ.data.settings;
  const roll = design.size !== "A4";
  const parts: Array<{ id: Part; label: string; hint?: ReactNode }> = [
    {
      id: "logo",
      label: "Logo",
      hint: !store.logoUrl ? <><UiText>No logo yet. Add one in</UiText> <PaneLink pane="branding"><UiText>Store &amp; branding</UiText></PaneLink></> : roll ? "On a full sheet only" : undefined,
    },
    {
      id: "contact",
      label: "Phone and email",
      hint: !store.contactPhone && !store.contactEmail ? <><UiText>None yet. Add them in</UiText> <PaneLink pane="contact"><UiText>Contact &amp; support</UiText></PaneLink></> : undefined,
    },
    {
      id: "address",
      label: "Shop address",
      hint: !storeAddress(store) ? <><UiText>No address yet. Add it in</UiText> <PaneLink pane="contact"><UiText>Contact &amp; support</UiText></PaneLink></> : undefined,
    },
    kind === "invoice"
      ? { id: "codes", label: "Product codes (SKU)", hint: roll ? "On a full sheet only" : undefined }
      : { id: "signatures", label: "Lines to sign on", hint: roll ? "On a full sheet only" : undefined },
  ];

  return (
    <section className="ui-settings-card" aria-labelledby="papers-title" data-testid="papers-pane">
      <div className="ui-settings-card-head">
        <div>
          <h2 id="papers-title" className="ui-settings-card-title"><UiText>Your printed papers</UiText></h2>
          <p className="ui-settings-card-desc"><UiText>Choose what each paper shows. The amounts and items on it never change.</UiText></p>
        </div>
      </div>

      <SegmentedControl<PaperKind> aria-label="Which paper" className="max-sm:w-full max-sm:[&>button]:flex-1 max-sm:[&>button]:px-1" value={kind} onChange={setKind} options={PAPER_KINDS.map((k) => ({ value: k, label: PAPER_NAMES[k].many }))} />
      <p className="mt-2 text-sm text-fg-muted"><UiText>{PAPER_NAMES[kind].from}</UiText></p>

      <div className="mt-5 grid gap-6 xl:grid-cols-[17rem_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          <div>
            <p className="mb-1.5 text-sm font-medium text-fg"><UiText>Paper size</UiText></p>
            <SegmentedControl<Paper> aria-label="Usual paper size" value={design.size} onChange={(size) => set({ size })} options={PAPER_OPTIONS} />
            <p className="mt-1.5 text-xs text-fg-muted"><UiText>The print page opens with this. 80 and 58 mm are receipt printers.</UiText></p>
          </div>

          <ul className="divide-y divide-line-subtle border-y border-line-subtle">
            {parts.map(({ id, label, hint }) => (
              <li key={id} className="flex min-h-11 items-center justify-between gap-3 py-2.5">
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-fg"><UiText>{label}</UiText></span>
                  {hint && <span className="block text-xs text-fg-muted"><UiText>{hint}</UiText></span>}
                </span>
                <Switch checked={design[id]} onChange={(on) => set({ [id]: on })} disabled={save.isPending} aria-label={label} />
              </li>
            ))}
          </ul>

          {kind === "invoice" && <p className="text-xs text-fg-muted"><UiText>Want a gift note or a shop name on it too? Choose it in <PaneLink pane="fields"><UiText>Your fields</UiText></PaneLink>.</UiText></p>}

          <div>
            <label htmlFor="paper-note" className="mb-1.5 block text-sm font-medium text-fg"><UiText>Note at the bottom</UiText></label>
            <Textarea id="paper-note" rows={3} maxLength={PAPER_NOTE_MAX} value={design.note} placeholder={kind === "invoice" ? "Exchange within 3 days with this invoice." : "Nothing"} onChange={(e) => set({ note: e.target.value })} />
            <p className="mt-1.5 text-xs text-fg-muted"><UiText>Any language. Keep private things out of it.</UiText></p>
          </div>

          {!builtIn && (
            <Button type="button" variant="ghost" size="sm" disabled={save.isPending} onClick={() => setDraft({ ...designs, [kind]: PAPER_DEFAULTS[kind] })}>
              Use the built-in look
            </Button>
          )}
        </div>

        <div className="ui-inset min-w-0 self-start bg-surface-muted p-3 sm:p-5 xl:sticky xl:top-20">
          <p className="mb-3 text-xs font-medium text-fg-muted"><UiText>Example</UiText></p>
          <PaperExample kind={kind} design={design} store={store} />
        </div>
      </div>

      {dirty && (
        <div className="ui-settings-footer" role="status">
          <p className="flex min-w-0 flex-1 items-center gap-2 text-sm text-fg">
            <span className="ui-settings-dirty-dot" aria-hidden="true" />
            <UiText>Not saved yet.</UiText>
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" disabled={save.isPending} onClick={() => setDraft(null)}>Cancel</Button>
            <Button type="button" size="sm" loading={save.isPending} onClick={() => draft && save.mutate(draft)} data-testid="papers-save">Save</Button>
          </div>
        </div>
      )}
    </section>
  );
}

function PaneLink({ pane, children }: { pane: string; children: ReactNode }) {
  return <Link href={`/admin/settings?pane=${pane}`} className="font-medium text-accent underline-offset-4 hover:underline">{children}</Link>;
}
