import type { OwnField } from "@clothing-brand/shared";
import { OWN_FIELD_TEXT_MAX } from "@clothing-brand/shared";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useUiWords } from "@/components/ui/ui-text";

/** The control for one of the store's own fields. `value` is what is stored ("" = empty). Passes on what `Field` gives it. */
export function OwnFieldInput({ field, value, onChange, emptyLabel = "—", ...rest }: {
  field: Pick<OwnField, "type" | "choices">;
  value: string;
  onChange: (value: string) => void;
  id: string;
  /** The "nothing chosen" option of a choice or a yes / no. */
  emptyLabel?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
}) {
  const say = useUiWords();
  if (field.type === "choice" || field.type === "yesno") {
    const options = field.type === "yesno" ? [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }] : field.choices.filter((c) => !c.hidden || c.id === value);
    return (
      <Select {...rest} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{say(emptyLabel)}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>{o.label}</option>
        ))}
      </Select>
    );
  }
  return (
    <Input
      {...rest}
      type={field.type === "date" ? "date" : "text"}
      inputMode={field.type === "number" ? "decimal" : undefined}
      maxLength={field.type === "text" ? OWN_FIELD_TEXT_MAX : undefined}
      autoComplete="off"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
