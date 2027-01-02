import { Children, useId, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

/** The card every order-detail section uses: one heading row (icon, title, optional actions), then content. Solid
 * surface — content stays opaque; glass is reserved for chrome. With nothing to say yet (no `children`) it is the heading
 * row alone — the title and its buttons, no paragraph explaining the emptiness. */
export function DetailSection({
  title,
  icon: Icon,
  actions,
  children,
  className,
  testId,
}: {
  title: string;
  icon: LucideIcon;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  testId?: string;
}) {
  const headingId = useId();
  const hasBody = Children.toArray(children).length > 0;
  return (
    <section aria-labelledby={headingId} data-testid={testId} data-card="default" className={cn("ui-card scroll-mt-20 md:scroll-mt-32", className)}>
      <div className={cn("flex min-h-[52px] flex-wrap items-center gap-2 px-4 py-2.5 sm:px-5", hasBody && "border-b border-line-subtle")}>
        <Icon size={15} className="shrink-0 text-fg-subtle" aria-hidden="true" />
        <h3 id={headingId} data-card-title="" className="ui-subheading flex-1">
          <UiText>{title}</UiText>
        </h3>
        {actions && <div className="flex max-w-full shrink-0 items-center gap-1.5">{actions}</div>}
      </div>
      {hasBody && <div className="px-4 py-4 sm:px-5">{children}</div>}
    </section>
  );
}

/** Label/value pair for the compact fact grids inside sections. */
export function Fact({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-xs font-semibold text-fg-subtle">{label}</dt>
      <dd className="mt-0.5 text-sm text-fg">{children}</dd>
    </div>
  );
}

/** Why an action isn't offered right now — shown instead of silently hiding it. */
export function BlockedHint({ children }: { children: ReactNode }) {
  return <p className="text-xs text-fg-subtle">{children}</p>;
}
