import type { OwnFieldShown } from "@clothing-brand/shared";
import { cn } from "@/lib/utils";

/** The store's own fields on a list's row, one short line each: "Gift note: Happy birthday". */
export function OwnFieldLines({ fields, max = 2, className }: { fields?: readonly OwnFieldShown[]; max?: number; className?: string }) {
  if (!fields?.length) return null;
  const rest = fields.slice(max);
  return (
    <span className={cn("block min-w-0 max-w-52 text-xs font-normal text-fg-muted", className)} data-testid="own-field-lines">
      {fields.slice(0, max).map((f) => (
        <span key={f.id} className="block truncate" title={`${f.name}: ${f.text}`}>
          {f.name}: <span className="text-fg">{f.text}</span>
        </span>
      ))}
      {rest.length > 0 && <span title={rest.map((f) => `${f.name}: ${f.text}`).join("\n")}>+{rest.length} more</span>}
    </span>
  );
}
