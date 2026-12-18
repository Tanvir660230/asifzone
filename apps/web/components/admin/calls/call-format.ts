import { businessDate, businessDayStartUtc } from "@clothing-brand/shared";
import { getStoreConfig } from "@/lib/store-config";

/** The number the Calls page shows on its right (or in a drawer on a phone). */
export interface SelectedNumber {
  phone: string;
  name: string | null;
  orderId: string | null;
}

/** "45 min", "2 h", "3 d": how long a missed call has waited. */
export function waitedFor(iso: string, now: number = Date.now()): string {
  const min = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} h`;
  return `${Math.floor(h / 24)} d`;
}

/** Talk time: "45s", "3:20", "1:02:05". */
export function talkTime(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(sec % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** When the store's business day began (store timezone), as an ISO instant: the "Today" tab's start. */
export function storeDayStartIso(now: Date = new Date()): string {
  const tz = getStoreConfig().timezone;
  return businessDayStartUtc(businessDate(now, tz), tz).toISOString();
}
