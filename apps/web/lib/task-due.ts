import { businessDate } from "@clothing-brand/shared";
import { getStoreConfig } from "@/lib/store-config";

/** My work's due days (components/admin/tasks): Late / Today / Coming up, counted in the shop's day. */
/** Calendar days from now's store day to the due instant's store day — the shop's day, whatever the viewer's own clock
 * says (the API ends "today"/"tomorrow" in the store timezone too). */
function dayDiffInStore(dueAt: string, now: Date, timeZone: string): number {
  const day = (d: Date) => Date.parse(`${businessDate(d, timeZone)}T00:00:00Z`);
  return Math.round((day(new Date(dueAt)) - day(now)) / 86_400_000);
}

export type DueBucket = "late" | "today" | "soon";

export function dueBucket(dueAt: string, now = new Date(), timeZone = getStoreConfig().timezone): DueBucket {
  const diff = dayDiffInStore(dueAt, now, timeZone);
  return diff < 0 ? "late" : diff === 0 ? "today" : "soon";
}

/** "Today", "Tomorrow", "Late · 2 days", "Mon 22 Dec". */
export function dueLabel(dueAt: string, now = new Date(), timeZone = getStoreConfig().timezone): string {
  const dayDiff = dayDiffInStore(dueAt, now, timeZone);
  if (dayDiff < 0) return dayDiff === -1 ? "Late · since yesterday" : `Late · ${-dayDiff} days`;
  if (dayDiff === 0) return "Today";
  if (dayDiff === 1) return "Tomorrow";
  return new Date(dueAt).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone });
}
