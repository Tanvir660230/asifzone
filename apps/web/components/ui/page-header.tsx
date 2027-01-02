import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

interface PageHeaderProps {
  title: string;
  description?: ReactNode;
  /** Store Console phones hide the description, as iOS large titles stand alone. Pass true when it carries live
   * figures the page is read for ("41 pending · 113 need attention"), not an explanation of the page. */
  descriptionOnPhone?: boolean;
  /** Right-aligned primary action(s). */
  action?: ReactNode;
  /** Small label above the title (section name, status). */
  eyebrow?: ReactNode;
  /** `lg` for top-level pages, `md` for sub-pages and the customer account area. */
  size?: "lg" | "md";
  /** Workspace pages (Orders): from xl the description sits beside the title and the block takes one short row, so the
   * list below gets the height. */
  dense?: boolean;
  /** Store Console phones: the title sits in the top bar and this block takes no room, so a daily list starts higher. The
   * page must offer its `action` somewhere else on a phone (Orders: beside the search). */
  titleInBar?: boolean;
  className?: string;
}

/** The single page-title block: title, optional description and actions; stacks on mobile. In the Store Console on
 * phones (globals.css, `[data-page-header]`) it tightens to a large title with one swipeable row of actions. */
export function PageHeader({ title, description, descriptionOnPhone, action, eyebrow, size = "lg", dense = false, titleInBar = false, className }: PageHeaderProps) {
  return (
    <div
      data-page-header=""
      className={cn(
        "flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4",
        size === "lg" ? "mb-8" : "mb-6",
        dense && "xl:mb-3 xl:items-center",
        titleInBar && "max-md:sr-only",
        className,
      )}
    >
      <div className={cn("min-w-0", dense && "xl:flex xl:items-baseline xl:gap-4")}>
        {eyebrow && <p data-page-eyebrow="" className="mb-1 text-caption font-semibold uppercase text-fg-subtle"><UiText>{eyebrow}</UiText></p>}
        <h1 data-title-in-bar={titleInBar ? "" : undefined} className={cn("font-display text-fg", size === "lg" ? "text-display-md" : "text-display-sm sm:text-display-md", dense && "xl:text-display-sm")}><UiText>{title}</UiText></h1>
        {description && (
          <p data-page-description={descriptionOnPhone ? "keep" : ""} className={cn("mt-1.5 text-sm text-fg-muted", dense && "xl:mt-0")}>
            <UiText>{description}</UiText>
          </p>
        )}
      </div>
      {action && (
        <div data-page-actions="" className={cn("flex shrink-0 flex-wrap items-center gap-2", titleInBar && "max-md:!hidden")}>
          {action}
        </div>
      )}
    </div>
  );
}
