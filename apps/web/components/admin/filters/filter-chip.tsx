import type { ButtonHTMLAttributes, ReactNode } from "react";
import { UiText } from "@/components/ui/ui-text";
import { cn } from "@/lib/utils";
import { chipBase, chipOff, chipOn } from "./chip-styles";

/** One choice that narrows a list: the console's only filter chip (chip-styles.ts), pressed or not, with how many it
 * holds. Put a row of them in `role="group"` with a name. Switching between two views of a page is SegmentedControl. */
export function FilterChip({
  on,
  count,
  children,
  className,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "aria-pressed"> & { on: boolean; count?: ReactNode; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} className={cn(chipBase, on ? chipOn : chipOff, "disabled:pointer-events-none disabled:opacity-40", className)} {...rest}>
      <UiText>{children}</UiText>
      {count !== undefined && count !== null && <span className="tabular-nums text-fg-muted">{count}</span>}
    </button>
  );
}
