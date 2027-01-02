"use client";

import { useEffect, useState, type ReactNode } from "react";
import { offeredOwnFields, ownFieldText, parseOwnFieldValue, readOwnFieldFilter, type OwnField, type OwnFieldPlace } from "@clothing-brand/shared";
import { Select } from "@/components/ui/select";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useOwnFields } from "@/hooks/use-own-fields";
import { OwnFieldInput } from "./own-field-input";
import { UiText } from "@/components/ui/ui-text";

/** The filter in words, for its chip: "Gift wrap: Red", or "Gift wrap: filled in". */
export function ownFieldFilterLabel(fields: readonly OwnField[], raw: string): string {
  const { id, value } = readOwnFieldFilter(raw);
  const field = fields.find((f) => f.id === id);
  if (!field) return "Your field: …";
  const fits = value && !("problem" in parseOwnFieldValue(field, value, value));
  return `${field.name}: ${!value ? "filled in" : fits ? ownFieldText(field, value) : value}`;
}

/** Filters a list by one of the store's own fields: which field, then what it holds (empty = anything). Nothing in a store
 * without fields. `wrap` lays out each control the way its page does. */
export function OwnFieldFilter({ place, value: raw, onChange, idPrefix, wrap }: { place: OwnFieldPlace; value: string; onChange: (raw: string) => void; idPrefix: string; wrap: (label: string, id: string, control: ReactNode) => ReactNode }) {
  const all = useOwnFields();
  const { id, value } = readOwnFieldFilter(raw);
  const fields = all.filter((f) => f.id === id || offeredOwnFields([f], place).length > 0);
  const field = fields.find((f) => f.id === id);
  if (!fields.length) return null;
  return (
    <>
      {wrap(
        "Your field",
        `${idPrefix}-own-field`,
        <Select id={`${idPrefix}-own-field`} value={id} onChange={(e) => onChange(e.target.value)}>
          <option value=""><UiText>Any</UiText></option>
          {fields.map((f) => (
            <option key={f.id} value={f.id}>{f.name}</option>
          ))}
        </Select>,
      )}
      {field && wrap(field.name, `${idPrefix}-own-value`, <FilterValue key={field.id} id={`${idPrefix}-own-value`} field={field} value={value} onChange={(v) => onChange(v ? `${field.id}~${v}` : field.id)} />)}
    </>
  );
}

/** Typed text waits for a pause before the list reloads; a pick goes at once. */
function FilterValue({ id, field, value, onChange }: { id: string; field: OwnField; value: string; onChange: (v: string) => void }) {
  const typing = field.type === "text" || field.type === "number";
  const [draft, setDraft] = useState(value);
  const settled = useDebouncedValue(draft, 350);
  useEffect(() => {
    if (typing && settled === draft && settled.trim() !== value) onChange(field.type === "number" ? settled.trim().replace(/,/g, "") : settled.trim());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);
  return <OwnFieldInput id={id} field={field} value={typing ? draft : value} onChange={typing ? setDraft : onChange} emptyLabel="Anything" />;
}
