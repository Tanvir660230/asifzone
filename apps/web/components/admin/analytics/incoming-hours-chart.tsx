"use client";

import type { PhoneCallStats } from "@clothing-brand/shared";
import { UiText, useUiWords } from "@/components/ui/ui-text";

const hourLabel = (h: number) => `${((h + 11) % 12) + 1}${h < 12 ? " am" : " pm"}`;
const TICKS = [0, 6, 12, 18];

/**
 * When customers ring the store: one thin column per store-local hour, answered below and missed on top, so the hours that
 * need someone on the phone stand out. Hover a column for its numbers; the list below the chart reads the same to a
 * screen reader.
 */
export function IncomingHoursChart({ hours }: { hours: PhoneCallStats["incomingByHour"] }) {
  const t = useUiWords();
  const max = Math.max(1, ...hours.map((h) => h.calls));
  return (
    <figure className="space-y-2" data-testid="incoming-hours">
      <div className="flex items-center gap-4 text-xs text-fg-muted" aria-hidden="true">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-accent" /> <UiText>Answered</UiText>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-warning-solid" /> <UiText>Missed</UiText>
        </span>
      </div>
      <div className="flex h-24 items-end gap-0.5 border-b border-line-subtle" aria-hidden="true">
        {hours.map((h) => {
          const answered = h.calls - h.missed;
          return (
            <div
              key={h.hour}
              className="group relative flex h-full flex-1 flex-col justify-end"
              title={`${hourLabel(h.hour)}: ${t(`${h.calls} calls, ${h.missed} missed`)}`}
            >
              {h.missed > 0 && <div className="rounded-t-[3px] bg-warning-solid" style={{ height: `${(h.missed / max) * 100}%` }} />}
              {answered > 0 && (
                <div
                  className={h.missed > 0 ? "mt-0.5 bg-accent" : "rounded-t-[3px] bg-accent"}
                  style={{ height: `${(answered / max) * 100}%` }}
                />
              )}
              <div className="absolute inset-0 rounded-sm group-hover:bg-fg/[0.04]" />
            </div>
          );
        })}
      </div>
      <div className="relative h-4 text-caption text-fg-subtle tabular-nums" aria-hidden="true">
        {TICKS.map((hour) => (
          <span key={hour} className="absolute -translate-x-0" style={{ left: `${(hour / 24) * 100}%` }}>
            {hourLabel(hour)}
          </span>
        ))}
      </div>
      <figcaption className="sr-only">
        <UiText>Incoming calls by hour</UiText>:{" "}
        {hours
          .filter((h) => h.calls > 0)
          .map((h) => `${hourLabel(h.hour)} ${t(`${h.calls} calls, ${h.missed} missed`)}`)
          .join("; ")}
      </figcaption>
    </figure>
  );
}
