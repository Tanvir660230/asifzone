import { Tag } from "lucide-react";
import type { OwnTagChip, OwnTagColour } from "@clothing-brand/shared";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** A tag's colour, by the design system's own shades. */
export const OWN_TAG_VARIANT: Record<OwnTagColour, NonNullable<BadgeProps["variant"]>> = { grey: "neutral", blue: "info", green: "success", amber: "warning", red: "danger" };
export const OWN_TAG_DOT: Record<OwnTagColour, string> = { grey: "bg-fg-subtle", blue: "bg-info-solid", green: "bg-success-solid", amber: "bg-warning-solid", red: "bg-danger-solid" };

/** The store's own tags on an order or a customer (docs/OWN_TAGS.md). Lists pass `max`: the rest become "+2", named on hover. */
export function OwnTagChips({ tags, max, className, title }: { tags?: readonly OwnTagChip[]; max?: number; className?: string; title?: string }) {
  if (!tags?.length) return null;
  const shown = max && tags.length > max ? tags.slice(0, max) : tags;
  const rest = tags.slice(shown.length);
  return (
    <span className={cn("inline-flex min-w-0 flex-wrap items-center gap-1", className)} data-testid="own-tags" title={title}>
      {shown.map((t) => (
        <Badge key={t.id} variant={OWN_TAG_VARIANT[t.colour]} className="max-w-40 gap-1 px-2">
          <Tag size={10} className="shrink-0" aria-hidden="true" />
          <span className="truncate" title={t.name}>{t.name}</span>
        </Badge>
      ))}
      {rest.length > 0 && (
        <span className="text-xs text-fg-muted" title={rest.map((t) => t.name).join(", ")}>
          +{rest.length}
          <span className="sr-only"> more: {rest.map((t) => t.name).join(", ")}</span>
        </span>
      )}
    </span>
  );
}
