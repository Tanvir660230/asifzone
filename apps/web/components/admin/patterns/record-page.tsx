import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

interface RecordPageProps {
  /** Where the record's list lives ("Purchase orders"). The shell shows the way back (the top bar's breadcrumb on
   * desktop, its back arrow on phones), as on the order page, so the page draws no second back link. */
  back: { href: string; label: string };
  /** The record's name or number. */
  title: ReactNode;
  /** One line of facts under the title (who, when, terms). */
  subtitle?: ReactNode;
  /** The record's status, beside the title — a Badge. */
  status?: ReactNode;
  /** The legal next steps for this status, primary first; they sit at the header's right and wrap on phones. */
  actions?: ReactNode;
  /** Side column (links, totals, timeline). With it the body is 2/3 + 1/3 from laptop width. */
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * The record page anatomy of DESIGN_SYSTEM §6, the same as the order page: one header row — title with its status,
 * a line of facts, the next actions on the right — then the record's sections, beside a 300–360px side column when
 * there is one. Every record (an order, a customer, a purchase order, a production run) reads the same way.
 */
export function RecordPage({ back, title, subtitle, status, actions, aside, children, className }: RecordPageProps) {
  return (
    <div data-pattern="record-page" data-back={back.href} className={cn("space-y-5", className)}>
      <div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="min-w-0 font-display text-display-sm text-fg sm:text-2xl sm:leading-10"><UiText>{title}</UiText></h1>
              {status}
            </div>
            {subtitle && <p className="mt-1 text-sm text-fg-muted"><UiText>{subtitle}</UiText></p>}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">{actions}</div>}
        </div>
      </div>
      {aside ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)]">
          <div className="min-w-0 space-y-5">{children}</div>
          <aside className="min-w-0 space-y-5">{aside}</aside>
        </div>
      ) : (
        children
      )}
    </div>
  );
}

/** One titled part of a record (its lines, its receipts, its statement). */
export function RecordSection({ title, description, action, children, className, ...rest }: { title: string; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string } & Record<`data-${string}`, string>) {
  return (
    <section className={cn("space-y-2", className)} {...rest}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h2 className="ui-subheading"><UiText>{title}</UiText></h2>
          {description && <p className="mt-0.5 text-sm text-fg-muted"><UiText>{description}</UiText></p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
