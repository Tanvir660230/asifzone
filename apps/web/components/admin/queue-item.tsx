import Link from "next/link";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

export type QueueSeverity = "critical" | "warning" | "info";

export interface QueueItemData {
  key: string;
  label: string;
  /** One line on what doing it means — the item should read as a task, not a metric. */
  hint: string;
  count: number;
  href: string;
  severity: QueueSeverity;
  icon: LucideIcon;
  /** The verb on the button when the item leads Home ("Review", "Call", "Refund"); "Open" when not given. */
  action?: string;
}

export const QUEUE_SEVERITY_ORDER: Record<QueueSeverity, number> = { critical: 0, warning: 1, info: 2 };

const SEVERITY_STYLE: Record<QueueSeverity, { chip: string; count: string }> = {
  critical: { chip: "bg-danger-soft text-danger-fg", count: "bg-danger-600 text-white" },
  warning: { chip: "bg-warning-soft text-warning-fg", count: "bg-warning-100 text-warning-fg" },
  info: { chip: "bg-surface-hover text-fg", count: "bg-surface-hover text-fg" },
};

/**
 * One queue item (blueprint P2.1, docs/DESIGN_SYSTEM.md §6): icon (its tint is the severity), the task in a few words, why in one line,
 * how many, and the whole row links to where it is done. It only goes away when the work is done — no dismiss. A list item
 * for a `<ul>` laid out by the caller (Home's work queue).
 */
export function QueueItem({ item }: { item: QueueItemData }) {
  const style = SEVERITY_STYLE[item.severity];
  const Icon = item.icon;
  return (
    // An odd last item spans both columns so the grid never ends on an empty tinted cell.
    <li className="bg-surface md:[&:last-child:nth-child(odd)]:col-span-2" data-testid={`action-${item.key}`}>
      <Link
        href={item.href}
        className="group relative flex h-full items-center gap-3.5 px-5 py-3.5 max-sm:min-h-14 max-sm:px-4 max-sm:py-2 transition-colors duration-150 ease-smooth hover:bg-surface-muted/70 focus-visible:bg-surface-muted focus-visible:outline-none sm:px-6"
      >
        <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", style.chip)}>
          <Icon size={17} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-fg line-clamp-2"><UiText>{item.label}</UiText></span>
          <span className="mt-0.5 block text-xs text-fg-muted line-clamp-2 max-sm:hidden"><UiText>{item.hint}</UiText></span>
        </span>
        <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums", style.count)}>{item.count}</span>
        <ChevronRight size={16} aria-hidden className="shrink-0 text-line-strong transition-transform duration-150 ease-smooth group-hover:translate-x-0.5 group-hover:text-fg-muted" />
      </Link>
    </li>
  );
}

/**
 * A lead item on Home (design programme 2026-12-24, ChatGPT concept 02): the few things that need a person now, as cards with
 * the count large, the reason in one line and a verb — "38 · COD orders waiting over 48 h · Review". The tint is the severity.
 * On a phone it is one row (count, reason, chevron), so four fit where one pair of cards did. The whole card is the link; the verb is drawn as a button inside it, not a second control. A list item, like QueueItem.
 */
export function QueueActionCard({ item }: { item: QueueItemData }) {
  return (
    <li className="min-w-0" data-testid={`action-${item.key}`}>
      <Link
        href={item.href}
        className={cn(
          "group flex h-full flex-col gap-1.5 rounded-xl border p-3.5 max-sm:min-h-14 max-sm:flex-row max-sm:items-center max-sm:gap-3 max-sm:px-3.5 max-sm:py-2 transition-colors duration-fast ease-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:p-4",
          item.severity === "critical" ? "border-danger-line bg-danger-soft/60 hover:bg-danger-soft" : item.severity === "warning" ? "border-warning-line bg-warning-soft/60 hover:bg-warning-soft" : "border-line bg-surface-muted/60 hover:bg-surface-hover",
        )}
      >
        <span className="flex items-center gap-2 max-sm:w-14 max-sm:shrink-0">
          <span className={cn("h-2 w-2 shrink-0 rounded-full", item.severity === "critical" ? "bg-danger-solid" : item.severity === "warning" ? "bg-warning-solid" : "bg-info-solid")} aria-hidden="true" />
          <span className="text-2xl font-semibold leading-none tabular-nums text-fg max-sm:text-lg max-sm:leading-none">{item.count}</span>
        </span>
        <span className="line-clamp-3 flex-1 text-sm text-fg max-sm:line-clamp-2"><UiText>{item.label}</UiText></span>
        <span className="mt-1 inline-flex min-h-8 max-w-full max-sm:mt-0 max-sm:min-h-0 max-sm:self-center max-sm:border-0 max-sm:bg-transparent max-sm:px-0 items-center gap-1 self-start whitespace-nowrap rounded-full border border-line bg-surface px-3 text-sm font-medium text-fg transition-colors duration-fast group-hover:border-line-strong">
          <span className="max-sm:sr-only"><UiText>{item.action ?? "Open"}</UiText></span>
          <ChevronRight size={14} aria-hidden="true" className="transition-transform duration-fast ease-smooth group-hover:translate-x-0.5" />
        </span>
      </Link>
    </li>
  );
}
