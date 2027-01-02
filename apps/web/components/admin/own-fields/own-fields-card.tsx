"use client";

import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ListPlus, Pencil } from "lucide-react";
import { offeredOwnFields, parseOwnFieldValue, type OwnField, type OwnFieldPlace, type OwnFieldShown } from "@clothing-brand/shared";
import { DetailSection, Fact } from "@/components/admin/orders/detail/detail-section";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { useOwnFields } from "@/hooks/use-own-fields";
import { describeApiError } from "@/lib/api-client";
import { saveOwnFieldValues } from "@/lib/api/own-fields";
import { cn } from "@/lib/utils";
import { OwnFieldInput } from "./own-field-input";

/** What one supplier or employee holds (own-fields-section.tsx). */
export const OWN_FIELD_VALUES_KEY = "own-field-values";
const REFRESH: Record<OwnFieldPlace, string[]> = { orders: ["admin-orders", "admin-order"], customers: ["admin-customers", "admin-customer"], suppliers: [OWN_FIELD_VALUES_KEY], employees: [OWN_FIELD_VALUES_KEY] };

/** The fields a record's form offers: its place's own, and one switched off since where it is still filled in, to empty it. */
export const fieldsToFill = (all: readonly OwnField[], place: OwnFieldPlace, held: readonly OwnFieldShown[]) =>
  all.filter((f) => offeredOwnFields([f], place).length > 0 || held.some((h) => h.id === f.id));

/** The store's own fields on an order or a customer (docs/OWN_FIELDS.md): what is filled in, and a form to change it. Nothing
 * at all in a store without fields. */
export function OwnFieldsCard({ place, recordId, held, canEdit }: { place: OwnFieldPlace; recordId: string; held?: readonly OwnFieldShown[]; canEdit: boolean }) {
  const all = useOwnFields();
  const [editing, setEditing] = useState(false);
  const shown = held ?? [];
  const fields = fieldsToFill(all, place, shown);
  const open = canEdit && fields.length > 0;
  if (!shown.length && !open) return null;
  return (
    <DetailSection
      title="Your fields"
      icon={ListPlus}
      testId="own-fields"
      actions={
        open && !editing ? (
          <Button variant="ghost" size="sm" onClick={() => setEditing(true)} data-testid="own-fields-edit">
            <Pencil size={14} aria-hidden="true" /> {shown.length ? "Edit" : "Fill in"}
          </Button>
        ) : undefined
      }
    >
      {editing ? (
        <OwnFieldsForm place={place} recordId={recordId} fields={fields} held={shown} onDone={() => setEditing(false)} />
      ) : shown.length ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          {shown.map((f) => (
            <Fact key={f.id} label={f.name} className={f.text.length > 28 ? "col-span-2" : undefined}>
              <span className="whitespace-pre-wrap break-words">{f.text}</span>
            </Fact>
          ))}
        </dl>
      ) : null}
    </DetailSection>
  );
}

export function OwnFieldsForm({ place, recordId, fields, held, wide, onDone }: { place: OwnFieldPlace; recordId: string; fields: OwnField[]; held: readonly OwnFieldShown[]; /** Two columns on a computer: the page's main column, not a side card. */ wide?: boolean; onDone: () => void }) {
  const queryClient = useQueryClient();
  const uid = useId();
  const now = (id: string) => held.find((h) => h.id === id)?.value ?? "";
  // Only what was touched is kept and sent, so two people filling in different fields don't undo each other.
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [tried, setTried] = useState(false);
  const changed = Object.entries(typed).filter(([id, v]) => v.trim() !== now(id));
  const problemOf = (f: OwnField) => {
    const r = parseOwnFieldValue(f, typed[f.id] ?? now(f.id), now(f.id));
    return "problem" in r ? r.problem : null;
  };

  const save = useMutation({
    mutationFn: () => saveOwnFieldValues(place, recordId, Object.fromEntries(changed)),
    onSuccess: async () => {
      await Promise.all(REFRESH[place].map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
      toast.success("Saved");
      onDone();
    },
    onError: (err) => toast.error(describeApiError(err, "That couldn't be saved")),
  });

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (fields.some(problemOf)) return;
        if (changed.length) save.mutate();
        else onDone();
      }}
    >
      <div className={cn("grid grid-cols-1 gap-3 sm:grid-cols-2", !wide && "lg:grid-cols-1")}>
        {fields.map((f) => (
          <Field key={f.id} htmlFor={`${uid}-${f.id}`} label={f.name} hint={f.hidden ? "Switched off in Settings: it can only be emptied." : undefined} error={tried ? problemOf(f) : undefined}>
            <OwnFieldInput id={`${uid}-${f.id}`} field={f} value={typed[f.id] ?? now(f.id)} onChange={(v) => setTyped((t) => ({ ...t, [f.id]: v }))} />
          </Field>
        ))}
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" disabled={save.isPending} onClick={onDone}>Cancel</Button>
        <Button type="submit" size="sm" loading={save.isPending} data-testid="own-fields-save">Save</Button>
      </div>
    </form>
  );
}
