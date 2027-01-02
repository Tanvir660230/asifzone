import { ListPlus } from "lucide-react";
import { parseOwnFieldValue, type OwnField } from "@clothing-brand/shared";
import { Field } from "@/components/ui/field";
import { OwnFieldInput } from "./own-field-input";
import { UiText, useUiWords } from "@/components/ui/ui-text";

/** Why a field on New order can't be saved as it is; null when it can. */
export function newOrderFieldProblem(field: OwnField, typed: string | undefined): string | null {
  const read = parseOwnFieldValue(field, typed ?? null);
  if ("problem" in read) return read.problem;
  return read.value === null && field.newOrder === "must" ? "Fill this in" : null;
}

/** The store's own fields that New order asks for (docs/OWN_FIELDS.md). Nothing in a store that asks for none. */
export function NewOrderFields({ fields, typed, tried, onChange }: { fields: readonly OwnField[]; typed: Record<string, string>; tried: boolean; onChange: (id: string, value: string) => void }) {
  const say = useUiWords();
  if (!fields.length) return null;
  return (
    <div className="ui-card p-5" data-testid="new-order-fields">
      <div className="mb-4 flex items-center gap-2.5">
        <ListPlus size={16} className="text-fg-subtle" aria-hidden="true" />
        <h2 className="ui-heading"><UiText>Your fields</UiText></h2>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {fields.map((f) => (
          <Field key={f.id} htmlFor={`own-${f.id}`} label={f.newOrder === "must" ? f.name : `${f.name} (${say("optional")})`} error={tried ? newOrderFieldProblem(f, typed[f.id]) : undefined}>
            <OwnFieldInput id={`own-${f.id}`} field={f} value={typed[f.id] ?? ""} onChange={(v) => onChange(f.id, v)} />
          </Field>
        ))}
      </div>
    </div>
  );
}
