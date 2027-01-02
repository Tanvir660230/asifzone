import {
  businessDate, formatMoney, metricDefinition, permissionsForAdmin, readReportQuery, reportDue, REPORT_LIST_KEY, REPORT_SCHEDULES_MAX,
  type ReportQuery, type ReportScheduleRow, type ReportTime,
} from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { captureError } from "../../lib/observability/error-capture";
import { computeMetrics, type MetricsResult } from "../../domain/metrics/metrics.service";
import { storeContext } from "../../domain/metrics/store-time";
import { pushToAdmins } from "../phone-calls/call-presence.service";

/** Saved reports sent to the person who asked for them (docs/OWN_REPORTS.md): a bell row only they see, and a phone notification where they allowed one. */
export const REPORT_NOTICE = "report.scheduled";
const ROWS_SHOWN = 5;

export async function listReportSchedules(adminId: string): Promise<ReportScheduleRow[]> {
  const rows = await prisma.reportSchedule.findMany({ where: { adminId }, select: { viewId: true, every: true }, orderBy: { createdAt: "asc" } });
  return rows.map((r) => ({ viewId: r.viewId, every: r.every as ReportTime }));
}

/** When this person gets this report; null stops it. Any report they can open: their own or one shared with the team. */
export async function setReportSchedule(adminId: string, viewId: string, every: ReportTime | null): Promise<ReportScheduleRow[]> {
  if (every === null) {
    await prisma.reportSchedule.deleteMany({ where: { adminId, viewId } });
    return listReportSchedules(adminId);
  }
  const view = await prisma.savedView.findFirst({ where: { id: viewId, listKey: REPORT_LIST_KEY, OR: [{ adminId }, { shared: true }] }, select: { query: true } });
  if (!view) throw AppError.notFound("Report not found");
  const report = readReportQuery(view.query);
  if (!report.figures.length || !report.preset) throw AppError.badRequest("Choose a period in the report first, such as Yesterday, and save it", { code: "REPORT_NEEDS_PERIOD" });
  if ((await prisma.reportSchedule.count({ where: { adminId, viewId: { not: viewId } } })) >= REPORT_SCHEDULES_MAX) {
    throw AppError.badRequest(`You can get up to ${REPORT_SCHEDULES_MAX} reports. Stop one first`, { code: "REPORT_SCHEDULE_LIMIT" });
  }
  await prisma.reportSchedule.upsert({ where: { adminId_viewId: { adminId, viewId } }, create: { adminId, viewId, every }, update: { every } });
  return listReportSchedules(adminId);
}

function figure(key: string, value: number | undefined, currency: string): string {
  const unit = metricDefinition(key)?.unit;
  if (value === undefined || Number.isNaN(value)) return "—";
  if (unit === "money") return formatMoney(value, currency);
  if (unit === "ratio") return `${Math.round(value * 1000) / 10}%`;
  return value.toLocaleString("en-US", { maximumFractionDigits: 1 });
}

/** "1 Jan 2027", or "27 Dec 2026 to 2 Jan 2027". */
function dates({ from, to }: { from: string; to: string }): string {
  const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
  return from === to ? day(from) : `${day(from)} to ${day(to)}`;
}

/** The report in a few lines: each figure on its own line, or the first rows when it is split. Pure. */
export function reportLines(report: ReportQuery, data: MetricsResult): string[] {
  const name = (k: string) => metricDefinition(k)?.label ?? k;
  if (!report.groupBy) {
    return report.figures.map((k) => {
      const change = data.previous?.changePct[k];
      const vs = change === null || change === undefined ? "" : ` (${change > 0 ? "+" : ""}${Math.round(change)}% vs before)`;
      return `${name(k)}: ${figure(k, data.metrics[k]?.value, data.currency)}${vs}`;
    });
  }
  const rows = data.groups ?? [];
  if (!rows.length) return ["Nothing in this period"];
  const lines = rows.slice(0, ROWS_SHOWN).map((r) => `${r.label}: ${report.figures.map((k) => `${name(k)} ${figure(k, r.metrics[k], data.currency)}`).join(", ")}`);
  return rows.length > ROWS_SHOWN ? [...lines, `${rows.length - ROWS_SHOWN} more in the report`] : lines;
}

/** Sends every report due today, once per person and day however often the job runs. One that fails doesn't stop the rest; the job then retries only it. */
export async function sendScheduledReports(now: Date = new Date()): Promise<number> {
  const { timezone } = await storeContext();
  const today = businessDate(now, timezone);
  const schedules = await prisma.reportSchedule.findMany({
    where: { OR: [{ lastSentOn: null }, { lastSentOn: { not: today } }] },
    include: { view: true, admin: { select: { id: true, isActive: true, role: true, ownRole: true } } },
  });
  let sent = 0;
  const failed: unknown[] = [];
  for (const s of schedules) {
    if (!reportDue(s.every as ReportTime, today)) continue;
    // Gone, no longer allowed to see reports, or the report is no longer shared with them: nothing is sent.
    if (!s.admin.isActive || !permissionsForAdmin(s.admin).includes("analytics.read") || !(s.view.adminId === s.adminId || s.view.shared)) continue;
    const report = readReportQuery(s.view.query);
    if (!report.figures.length || !report.preset) continue;
    try {
      const data = await computeMetrics({ metrics: report.figures, range: { preset: report.preset }, ...(report.groupBy ? { groupBy: report.groupBy, limit: 50 } : {}), ...(report.compare ? { compare: "previous" as const } : {}) }, now);
      const title = `${s.view.label}, ${dates(data.range)}`;
      const body = reportLines(report, data).join("\n");
      const link = `/admin/analytics/custom?${s.view.query}&view=${s.viewId}`;
      const mine = await prisma.$transaction(async (tx) => {
        const { count } = await tx.reportSchedule.updateMany({ where: { id: s.id, OR: [{ lastSentOn: null }, { lastSentOn: { not: today } }] }, data: { lastSentOn: today } });
        if (count) await tx.notification.create({ data: { type: REPORT_NOTICE, title, body, link, adminId: s.adminId } });
        return count > 0;
      });
      if (!mine) continue;
      sent += 1;
      // The bell row is the message; the phone notification is a copy and never fails the job.
      await pushToAdmins([s.adminId], { title, body, url: link, tag: `report-${s.viewId}`, kind: "report" }).catch((err) => captureError(err, { msg: "[report-schedules] push failed:" }));
    } catch (err) {
      failed.push(err);
      captureError(err, { msg: `[report-schedules] report ${s.viewId} failed:` });
    }
  }
  if (failed.length) throw failed[0];
  return sent;
}
