"use client";

import { History, Store } from "lucide-react";
import type { PrintPrefsSource } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

const SOURCE_TEXT: Record<PrintPrefsSource, string> = {
  device: "Your last settings on this device",
  account: "Your last settings from another device",
  store: "The shop's default settings",
  none: "Standard settings",
};

export interface PrintPrefsBarProps {
  /** Where the settings the page opened with came from; null while they load. */
  source: PrintPrefsSource | null;
  /** The current setup in one short line. */
  summary: string;
  /** Last printed setups, newest first, excluding the current one. */
  recent: Array<{ summary: string; apply: () => void }>;
  /** Shown when a shop default exists and differs from the current setup. */
  onUseShopDefault?: () => void;
  /** Shown to admins who may set the shop default, when the current setup isn't it already. */
  onMakeShopDefault?: () => void;
  className?: string;
}

/**
 * The strip at the top of a print page that says which settings are in use and offers the last setups in one tap
 * (docs/superpowers/plans/2026-12-11-print-settings-sync.md).
 */
export function PrintPrefsBar({ source, summary, recent, onUseShopDefault, onMakeShopDefault, className }: PrintPrefsBarProps) {
  return (
    <section aria-label="Print settings in use" data-testid="print-prefs-bar" className={cn("ui-card p-3", className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="text-xs text-fg-muted" data-testid="print-prefs-source" aria-live="polite">
            <UiText>{source ? SOURCE_TEXT[source] : "Loading your settings…"}</UiText>
          </p>
          <p className="truncate text-sm font-medium text-fg" data-testid="print-prefs-summary">
            <UiText>{summary}</UiText>
          </p>
        </div>
        {(onUseShopDefault || onMakeShopDefault) && (
          <div className="flex flex-wrap gap-2">
            {onUseShopDefault && (
              <Button type="button" variant="ghost" size="sm" onClick={onUseShopDefault}>
                <Store size={14} aria-hidden /> Use shop default
              </Button>
            )}
            {onMakeShopDefault && (
              <Button type="button" variant="outline" size="sm" onClick={onMakeShopDefault} data-testid="print-prefs-make-default">
                Make this the shop default
              </Button>
            )}
          </div>
        )}
      </div>
      {recent.length > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-line-subtle pt-2.5">
          <span className="flex items-center gap-1 text-xs text-fg-muted">
            <History size={13} aria-hidden /> <UiText>Recent</UiText>
          </span>
          {recent.map((r, i) => (
            <button
              key={`${r.summary}-${i}`}
              type="button"
              onClick={r.apply}
              data-testid="print-prefs-recent"
              className="ui-tap-min rounded-full border border-line bg-surface-muted px-3 py-1 text-xs font-medium text-fg transition hover:border-line-strong hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <UiText>{r.summary}</UiText>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
