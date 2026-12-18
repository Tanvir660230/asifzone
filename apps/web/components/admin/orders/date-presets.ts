/** One-tap date ranges for the Orders list's "Placed" filter: the ranges a shop asks about every day. */
export const DATE_PRESETS = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "last7", label: "Last 7 days" },
  { id: "thisMonth", label: "This month" },
  { id: "lastMonth", label: "Last month" },
] as const;
export type DatePresetId = (typeof DATE_PRESETS)[number]["id"];

/** Calendar maths on "YYYY-MM-DD" strings in UTC, so no time zone or daylight shift can move a day. */
const parse = (day: string) => new Date(`${day}T00:00:00Z`);
const format = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => {
  const d = parse(day);
  d.setUTCDate(d.getUTCDate() + n);
  return format(d);
};

/** The from/to (both inclusive) of a preset, counted from `today` — the store's own date (todayLocal()). */
export function datePresetRange(id: DatePresetId, today: string): { from: string; to: string } {
  switch (id) {
    case "today":
      return { from: today, to: today };
    case "yesterday": {
      const y = addDays(today, -1);
      return { from: y, to: y };
    }
    case "last7":
      return { from: addDays(today, -6), to: today };
    case "thisMonth":
      return { from: `${today.slice(0, 8)}01`, to: today };
    case "lastMonth": {
      const firstOfThis = `${today.slice(0, 8)}01`;
      const end = addDays(firstOfThis, -1);
      return { from: `${end.slice(0, 8)}01`, to: end };
    }
  }
}

/** Which preset a from/to pair is, so its chip shows pressed; null for an empty or hand-picked range. */
export function activeDatePreset(range: { from: string; to: string }, today: string): DatePresetId | null {
  if (!range.from || !range.to) return null;
  return DATE_PRESETS.find((p) => {
    const r = datePresetRange(p.id, today);
    return r.from === range.from && r.to === range.to;
  })?.id ?? null;
}
