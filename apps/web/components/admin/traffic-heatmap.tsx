"use client";

import { useMemo, useState } from "react";
import type { HeatmapCell } from "@/lib/api/admin-analytics";
import { UiText, useUiWords } from "@/components/ui/ui-text";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// Sparse hour labels so the header doesn't turn into 24 crowded ticks.
const HOUR_LABEL_STEP = 3;

function formatHour(hour: number): string {
  if (hour === 0) return "12a";
  if (hour === 12) return "12p";
  return hour < 12 ? `${hour}a` : `${hour - 12}p`;
}

/** Day-of-week × hour-of-day traffic grid, one sequential hue (ink) light→dark by pageview count.
 * A hovered cell updates the banner above the grid instead of a floating tooltip — simpler to
 * position correctly across 168 small cells. */
export function TrafficHeatmap({ cells }: { cells: HeatmapCell[] }) {
  const [hovered, setHovered] = useState<HeatmapCell | null>(null);

  const t = useUiWords();
  const at = (c: { dow: number; hour: number; count: number }) => `${t(DAY_LABELS[c.dow]!)} · ${formatHour(c.hour)} — ${t(`${c.count} pageview${c.count === 1 ? "" : "s"}`)}`;
  const { grid, max } = useMemo(() => {
    const g: HeatmapCell[][] = Array.from({ length: 7 }, () => Array(24).fill(null));
    let m = 0;
    for (const cell of cells) {
      g[cell.dow]![cell.hour] = cell;
      if (cell.count > m) m = cell.count;
    }
    return { grid: g, max: Math.max(1, m) };
  }, [cells]);

  if (cells.every((c) => c.count === 0)) {
    return <p className="py-8 text-center text-sm text-fg-subtle"><UiText>No pageview data yet for this window.</UiText></p>;
  }

  return (
    <div>
      <p className="mb-3 h-4 text-xs text-fg-muted">
        {hovered ? at(hovered) : <UiText>Hover a cell for the exact count.</UiText>}
      </p>
      <div className="overflow-x-auto">
        <div className="min-w-[640px]">
          <div className="mb-1 grid grid-cols-[32px_repeat(24,1fr)] gap-[2px]">
            <div />
            {Array.from({ length: 24 }, (_, hour) => (
              <div key={hour} className="text-center text-xs text-fg-subtle">
                {hour % HOUR_LABEL_STEP === 0 ? formatHour(hour) : ""}
              </div>
            ))}
          </div>
          {grid.map((row, dow) => (
            <div key={dow} className="mb-[2px] grid grid-cols-[32px_repeat(24,1fr)] gap-[2px]">
              <div className="flex items-center text-xs text-fg-muted"><UiText>{DAY_LABELS[dow]}</UiText></div>
              {row.map((cell, hour) => {
                const alpha = cell.count === 0 ? 0.05 : 0.12 + (cell.count / max) * 0.78;
                return (
                  <div
                    key={hour}
                    title={at({ dow, hour, count: cell.count })}
                    onMouseEnter={() => setHovered(cell)}
                    onMouseLeave={() => setHovered(null)}
                    className="aspect-square rounded-sm"
                    style={{ backgroundColor: `rgb(var(--color-ink-900) / ${alpha})` }}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-3 flex items-center justify-end gap-2 text-xs text-fg-subtle">
        <span><UiText>Less</UiText></span>
        {[0.05, 0.2, 0.4, 0.6, 0.9].map((alpha) => (
          <span key={alpha} className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: `rgb(var(--color-ink-900) / ${alpha})` }} />
        ))}
        <span><UiText>More</UiText></span>
      </div>
    </div>
  );
}
