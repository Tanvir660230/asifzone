import Link from "next/link";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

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
}

export const QUEUE_SEVERITY_ORDER: Record<QueueSeverity, number> = { critical: 0, warning: 1, info: 2 };

const SEVERITY_STYLE: Record<QueueSeverity, { chip: string; count: string }> = {
  critical: { chip: "bg-danger-soft text-danger-fg", count: "bg-danger-600 text-white" },
  warning: { chip: "bg-warning-soft text-warning-fg", count: "bg-warning-100 text-warning-fg" },
  info: { chip: "bg-surface-hover text-ink-700", count: "bg-surface-hover text-ink-700" },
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
        className="group relative flex h-full items-center gap-3.5 px-5 py-3.5 transition-colors duration-150 ease-smooth hover:bg-surface-muted/70 focus-visible:bg-surface-muted focus-visible:outline-none sm:px-6"
      >
        <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", style.chip)}>
          <Icon size={17} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium leading-snug text-fg line-clamp-2">{item.label}</span>
          <span className="mt-0.5 block text-xs text-fg-muted line-clamp-2">{item.hint}</span>
        </span>
        <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums", style.count)}>{item.count}</span>
        <ChevronRight size={16} aria-hidden className="shrink-0 text-ink-300 transition-transform duration-150 ease-smooth group-hover:translate-x-0.5 group-hover:text-fg-muted" />
      </Link>
    </li>
  );
}
