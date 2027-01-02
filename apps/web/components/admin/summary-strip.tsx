import type { ReactNode } from "react";
import { UiText } from "@/components/ui/ui-text";
import { cn } from "@/lib/utils";

export interface SummaryFigure {
  label: string;
  value: ReactNode;
  /** `warning` marks a count that needs a look (only when it is above 0); `accent` a money headline. */
  tone?: "default" | "warning" | "accent";
}

/**
 * A list page's headline numbers in one calm strip above the list (DESIGN_SYSTEM §6, density `kpi-strip`): one card,
 * figures side by side divided by hairlines, so the list starts high on the page instead of under a row of tall tiles.
 * On a phone the figures sit two to a row, so none is cut off at the edge.
 */
export function SummaryStrip({ figures, loading, className }: { figures: SummaryFigure[]; loading?: boolean; className?: string }) {
  return (
    // Can scroll sideways on a tablet, so it takes keyboard focus (WCAG 2.1.1 scrollable region).
    <div data-summary-strip="" role="region" aria-label="Summary" tabIndex={0} className={cn("ui-card mb-4 overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50", className)}>
      <dl className="grid min-h-kpi-strip grid-cols-2 gap-px bg-line-subtle sm:flex sm:min-w-max">
        {figures.map((f) => (
          <div key={f.label} className="flex min-w-0 flex-col justify-center bg-surface px-4 py-2.5 last:odd:col-span-2 sm:min-w-max sm:flex-1">
            <dt className="flex items-center gap-1.5 text-xs sm:whitespace-nowrap text-fg-muted">
              {f.tone === "warning" && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning-solid" aria-hidden />}
              <UiText>{f.label}</UiText>
            </dt>
            <dd className={cn("mt-0.5 whitespace-nowrap text-lg font-semibold tabular-nums leading-tight", f.tone === "accent" ? "text-accent" : "text-fg")}>
              {loading ? <span className="inline-block h-5 w-16 rounded ui-skeleton align-middle" aria-hidden /> : f.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
