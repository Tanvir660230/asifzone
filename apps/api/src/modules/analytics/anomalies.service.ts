/**
 * Anomalies and the daily brief (docs/METRICS_REGISTRY.md §4.9). A business day's counts — the §4.5 ops events and
 * website visits (all, and per §4.6 channel) — against the same weekday over the previous four weeks; a day in progress
 * is compared "by this time". The brief reads the day's pulse, sales and best channel, the queues now and the anomalies.
 */
import { scheduledDueToday } from "../orders/order-schedule.service";
import { addDays, readAlertNumbers, businessDate, businessDayStartUtc, resolveBusinessRange } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { cacheSwr } from "../../config/redis";
import { AppError } from "../../lib/app-error";
import { computeMetrics } from "../../domain/metrics/metrics.service";
import { storeContext } from "../../domain/metrics/store-time";
import { detectAnomaly, type Anomaly } from "./anomalies";
import { captureError } from "../../lib/observability/error-capture";
import { getProviders } from "../../providers/registry";
import { getSettings } from "../settings/settings.service";
import { getSmsSettings } from "../sms-settings/sms-settings.service";
import { BRIEF_SMS_MAX, composeBrief, type BriefCalls, type DailyBrief } from "./daily-brief";
import { phoneCallStats } from "../phone-calls/phone-calls.service";
import { allStockItems } from "../../domain/stock/stock-items.service";

/** Ready-made items (not materials) still in stock that run out within the store's runOutDays at their recent pace. */
async function runningOutSoon(withinDays: number): Promise<Array<{ name: string; daysLeft: number }>> {
  const { items } = await allStockItems({ canSeeCost: false });
  return items
    .filter((i) => i.group !== "MATERIAL" && i.stock > 0 && i.daysLeft !== null && i.daysLeft <= withinDays)
    .map((i) => ({ name: i.label, daysLeft: i.daysLeft! }));
}
import { financeAlerts } from "../../domain/finance/finance-alerts.service";
import { comparisonDates, countOps, type OpsCountKey } from "./ops-pulse";
import { getOpsPulse, loadOpsEvents } from "./ops-pulse.service";
import { getChannelPerformance, sessionStarts } from "./traffic.service";

const CACHE_TTL_SECONDS = 60;
/** A channel needs this many visits on a usual day before its swings are worth reporting. */
const MIN_CHANNEL_VISITS = 10;

const OPS_CHECKS: Array<[OpsCountKey, string]> = [
  ["placed", "Orders"],
  ["confirmed", "Confirmed orders"],
  ["booked", "Parcels sent"],
  ["delivered", "Deliveries"],
  ["returned", "Refused parcels"],
  ["cancelled", "Cancellations"],
];

function parseDate(date: string | undefined, today: string): string {
  if (date === undefined) return today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw AppError.badRequest("date must be YYYY-MM-DD", { code: "INVALID_RANGE" });
  if (date > today) throw AppError.badRequest("date can't be in the future", { code: "INVALID_RANGE" });
  return date;
}

export interface AnomalyReport {
  date: string;
  partialDay: boolean;
  asOf: string | null;
  anomalies: Anomaly[];
}

/** What's unusual about a business day (default today, compared by this time), most unusual first. */
export async function getAnomalies(dateInput?: string, now: Date = new Date()): Promise<AnomalyReport> {
  const { timezone, currency } = await storeContext();
  const today = businessDate(now, timezone);
  const date = parseDate(dateInput, today);
  const partialDay = date === today;
  const cutoffMs = partialDay ? now.getTime() - businessDayStartUtc(date, timezone).getTime() : undefined;
  // One entry per business day (it used to be one per minute for today, so the cache was nearly always cold): fresh for a
  // minute, then served at once while a background refresh brings it up to the minute (admin audit phase 5).
  const key = `analytics:v2:anomalies:${timezone}:${date}`;
  return cacheSwr(key, { freshSeconds: CACHE_TTL_SECONDS, staleSeconds: partialDay ? 10 * 60 : 24 * 3600 }, async () => {
  const window = resolveBusinessRange({ from: addDays(date, -28), to: date }, timezone, now);
  const baselineDates = comparisonDates(date).sameWeekday;
  const [events, visits] = await Promise.all([loadOpsEvents(window, currency), sessionStarts(window)]);
  const counts = countOps(events, [date, ...baselineDates], timezone, cutoffMs);

  const anomalies: Anomaly[] = [];
  for (const [k, label] of OPS_CHECKS) {
    const a = detectAnomaly({ key: k, label, value: counts[date]![k], baseline: baselineDates.map((d) => counts[d]![k]) });
    if (a) anomalies.push(a);
  }

  // Visits: all, and per channel — cut at the same time of day, bucketed by business date.
  const dayIndex = new Map([date, ...baselineDates].map((d, i) => [d, i]));
  const total = new Array<number>(dayIndex.size).fill(0);
  const byChannel = new Map<string, number[]>();
  for (const v of visits) {
    const d = businessDate(v.at, timezone);
    const i = dayIndex.get(d);
    if (i === undefined) continue;
    if (cutoffMs !== undefined && v.at.getTime() - businessDayStartUtc(d, timezone).getTime() >= cutoffMs) continue;
    total[i]! += 1;
    const arr = byChannel.get(v.channel) ?? new Array<number>(dayIndex.size).fill(0);
    arr[i]! += 1;
    byChannel.set(v.channel, arr);
  }
  const visitsAnomaly = detectAnomaly({ key: "sessions", label: "Website visits", value: total[0]!, baseline: total.slice(1) });
  if (visitsAnomaly) anomalies.push(visitsAnomaly);
  for (const [channel, arr] of byChannel) {
    const base = arr.slice(1);
    if (base.reduce((s, v) => s + v, 0) / base.length < MIN_CHANNEL_VISITS) continue;
    const a = detectAnomaly({ key: `sessions:${channel}`, label: `Visits from ${channel}`, value: arr[0]!, baseline: base });
    if (a) anomalies.push(a);
  }

  const report: AnomalyReport = { date, partialDay, asOf: partialDay ? now.toISOString() : null, anomalies: anomalies.sort((a, b) => b.score - a.score) };
  return report;
  });
}

/** The day on the phones, from the call report and the automatic-call log. */
async function callsOfDay(from: Date, to: Date): Promise<BriefCalls> {
  const [stats, auto] = await Promise.all([
    phoneCallStats(from, to),
    prisma.autoConfirmCall.groupBy({ by: ["status", "outcome"], where: { requestedAt: { gte: from, lt: to } }, _count: { _all: true } }),
  ]);
  const sum = (f: (r: (typeof auto)[number]) => boolean) => auto.filter(f).reduce((n, r) => n + r._count._all, 0);
  const called = sum((r) => r.status !== "FAILED");
  return {
    made: stats.byHour.reduce((n, h) => n + h.calls, 0),
    answered: stats.byHour.reduce((n, h) => n + h.answered, 0),
    incoming: stats.incoming.calls,
    missed: stats.incoming.missed,
    confirmedBy: stats.byStaff.map((s) => ({ name: s.name, confirmed: s.confirmed })),
    auto: called ? { called, confirmed: sum((r) => r.outcome === "CONFIRMED") } : null,
  };
}

export interface DailyBriefReport extends DailyBrief {
  date: string;
  partialDay: boolean;
}

/** The brief for a business day — by default yesterday, the last complete day. */
export async function getDailyBrief(dateInput?: string, now: Date = new Date()): Promise<DailyBriefReport> {
  const { timezone, currency } = await storeContext();
  const today = businessDate(now, timezone);
  const date = parseDate(dateInput ?? addDays(today, -1), today);
  const dayStart = businessDayStartUtc(date, timezone);
  // A finished day barely changes (a late delivery at most): cached per day, refreshed in the background (phase 5).
  return cacheSwr(`analytics:v1:daily-brief:${timezone}:${date}`, { freshSeconds: date === today ? 60 : 300, staleSeconds: date === today ? 10 * 60 : 24 * 3600 }, async () => {
  const { runOutDays } = readAlertNumbers(await getSettings());
  const [pulse, metrics, channels, anomalies, money, runningOut, calls] = await Promise.all([
    getOpsPulse(date, now),
    computeMetrics({ metrics: ["realised_net_sales", "payments_received"], range: { from: date, to: date } }, now),
    getChannelPerformance(undefined, dayStart, dayStart),
    getAnomalies(date, now),
    // The brief must still go out when the books can't be read (not started, a failing check): no money lines then.
    financeAlerts().catch(() => null),
    // Same rule for stock: a failing stock read leaves the run-out line out, never the brief.
    runningOutSoon(runOutDays).catch(() => []),
    // And for the phones: no call lines when the call log can't be read.
    callsOfDay(dayStart, businessDayStartUtc(addDays(date, 1), timezone)).catch(() => null),
  ]);
  const top = channels.channels.filter((c) => c.channel !== null && c.orders > 0).sort((a, b) => b.orders - a.orders)[0];
  const brief = composeBrief({
    date,
    currency,
    day: pulse.day,
    typical: pulse.typical,
    netSales: metrics.metrics.realised_net_sales?.value ?? 0,
    cashIn: metrics.metrics.payments_received?.value ?? 0,
    topChannel: top ? { label: top.label, orders: top.orders, conversionRate: top.conversionRate } : null,
    queues: pulse.queues,
    anomalies: anomalies.anomalies,
    moneyAlerts: money?.alerts.map((a) => ({ severity: a.severity, title: a.title, count: a.count })),
    runningOut,
    runOutDays,
    calls,
  });
  return { date, partialDay: date === today, ...brief };
  });
}

/** The morning notification: yesterday's brief in the admin bell, linking to the daily pulse. Once per store day: the job is
 * retried when a busy minute makes it fail (jobs/daily-schedules.ts), and a retry after a brief went out sends nothing. */
export async function sendMorningBrief(now: Date = new Date()): Promise<DailyBriefReport | null> {
  const { timezone } = await storeContext();
  const today = businessDate(now, timezone);
  const sentToday = { gte: businessDayStartUtc(today, timezone), lt: businessDayStartUtc(addDays(today, 1), timezone) };
  if (await prisma.notification.findFirst({ where: { type: "analytics.daily_brief", createdAt: sentToday }, select: { id: true } })) return null;
  const brief = await getDailyBrief(undefined, now);
  // Awaited (not notify()'s fire-and-forget) so a failed write fails the job and the retry sends it.
  await prisma.notification.create({
    data: {
      type: "analytics.daily_brief",
      title: brief.headline,
      body: [...brief.lines, ...(brief.watch.length ? [`Watch: ${brief.watch.join("; ")}`] : [])].join("\n"),
      link: "/admin/analytics/operations",
    },
  });
  // Scheduled orders whose send day has come: their own bell row (orders people see it), and a line in the SMS.
  const scheduled = await scheduledDueToday(now);
  if (scheduled > 0) {
    await prisma.notification.create({
      data: {
        type: "order.scheduled_due",
        title: `${scheduled} scheduled order${scheduled === 1 ? "" : "s"} to send today`,
        body: "Call each customer, then confirm and send.",
        link: "/admin/orders?queue=onHold",
      },
    });
  }
  await textMorningBrief(brief, scheduled);
  return brief;
}

/** The same brief as one SMS to the admin alert phones, when the owner switched it on (SMS notifications › Admin alerts).
 * After the bell row, and never throwing: the bell row is the once-a-day marker, so a failed text is logged, not retried —
 * a retry would skip the brief anyway, and a text must not go out twice. */
async function textMorningBrief(brief: DailyBriefReport, scheduled = 0): Promise<void> {
  try {
    const sms = await getSmsSettings();
    const phones = sms.adminAlertPhones.split(",").map((p) => p.trim()).filter(Boolean);
    if (!sms.adminDailyBriefEnabled || !phones.length) return;
    const { storeName } = await getSettings();
    // An old cached brief (from before `sms` existed) falls back to its headline.
    const sendToday = scheduled > 0 ? ` Send today: ${scheduled} scheduled.` : "";
    const body = `${storeName}: ${brief.sms ?? brief.headline}${sendToday}`.slice(0, BRIEF_SMS_MAX);
    const results = await Promise.allSettled(phones.map((to) => getProviders().sms.send({ to, body })));
    results.forEach((r, i) => {
      if (r.status === "rejected") captureError(r.reason, { msg: `[daily-brief] SMS to ${phones[i]} failed:` });
    });
  } catch (err) {
    captureError(err, { msg: "[daily-brief] SMS skipped:" });
  }
}
