import { integrationSetting } from "../../config/integration-overrides";

/** What Settings › Integrations › Steadfast says about the daily automatic pickup (auto-pickup.service.ts). */
const DEFAULT_TIME = 16 * 60;
const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

export interface AutoPickupSettings {
  on: boolean;
  /** Minutes after midnight, store time. */
  time: number;
  /** Weekdays it runs on, 0 = Sunday. */
  days: number[];
  minParcels: number;
  note: string | null;
}

function parseTime(raw: string): number {
  const m = /^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/i.exec(raw.trim());
  if (!m) return DEFAULT_TIME;
  let hour = Number(m[1]);
  const minute = Number(m[2] ?? 0);
  const half = m[3]?.toLowerCase();
  if (half === "pm" && hour < 12) hour += 12;
  if (half === "am" && hour === 12) hour = 0;
  return hour > 23 || minute > 59 ? DEFAULT_TIME : hour * 60 + minute;
}

function parseDays(raw: string): number[] {
  const found = DAY_NAMES.map((name, i) => (raw.toLowerCase().includes(name) ? i : -1)).filter((i) => i >= 0);
  return found.length ? found : [0, 1, 2, 3, 4, 5, 6];
}

export function autoPickupSettings(): AutoPickupSettings {
  const min = Number.parseInt(integrationSetting("STEADFAST_AUTO_PICKUP_MIN").trim(), 10);
  return {
    on: integrationSetting("STEADFAST_AUTO_PICKUP") === "on",
    time: parseTime(integrationSetting("STEADFAST_AUTO_PICKUP_TIME")),
    days: parseDays(integrationSetting("STEADFAST_AUTO_PICKUP_DAYS")),
    minParcels: Number.isFinite(min) && min > 0 ? min : 1,
    note: integrationSetting("STEADFAST_AUTO_PICKUP_NOTE").trim() || null,
  };
}
