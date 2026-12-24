"use client";

import type { ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { variants } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface BulkActionBarProps {
  /** Number of selected rows; the bar is hidden at 0. */
  count: number;
  /** e.g. "orders" — used in the bar's accessible name. */
  itemLabel?: string;
  /** A short fact about the selection (the orders' total), kept beside the count. */
  summary?: ReactNode;
  children: ReactNode;
  /** Clears the selection. Shown as a close button: top right of the bar on a phone, at the end on wider screens. */
  onClear?: () => void;
  className?: string;
}

/** Floating glass bar for actions on a table selection: appears when something is selected,
 * centered above the bottom edge on every screen size. */
export function BulkActionBar({ count, itemLabel = "items", summary, children, onClear, className }: BulkActionBarProps) {
  return (
    <AnimatePresence>
      {count > 0 && (
        <motion.div
          variants={variants.rise}
          initial="hidden"
          animate="visible"
          exit="exit"
          role="region"
          aria-label={`Actions for ${count} selected ${itemLabel}`}
          data-hide-on-keyboard=""
          className={cn(
            // Above the admin's tab bar and a floating call, and clear of the call's own column on a laptop (--admin-tab-bar-h,
            // --call-lift, --call-rail-w: globals.css); plain 1rem up from the bottom everywhere else.
            "glass-panel fixed inset-x-0 right-[var(--call-rail-w,0px)] bottom-[calc(var(--admin-tab-bar-h,0px)+var(--call-lift,0px)+1rem)] z-dock mx-auto flex w-fit max-w-[calc(100vw-2rem)] flex-wrap items-center gap-2 rounded-2xl px-4 py-3 text-sm",
            className,
          )}
        >
          <span className="flex items-center gap-1.5 font-medium text-ink-800 max-sm:order-[-2]">
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-xs font-semibold text-accent-fg">
              {count}
            </span>
            selected
          </span>
          {summary !== undefined && <span className="text-sm tabular-nums text-fg-muted max-sm:order-[-2]">{summary}</span>}
          <span className="mx-1 h-5 w-px bg-line max-sm:hidden" aria-hidden="true" />
          {children}
          {onClear && (
            <>
              {/* On a phone the actions wrap onto several rows; the close button stays on the first row, beside the count. */}
              <IconButton onClick={onClear} aria-label="Clear selection" className="ml-auto max-sm:order-[-1] max-sm:-my-1.5 max-sm:-mr-2">
                <X size={16} />
              </IconButton>
              <span className="h-0 basis-full max-sm:order-[-1] sm:hidden" aria-hidden="true" />
            </>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
