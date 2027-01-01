/**
 * Staff leave (docs/FINANCE_PAYROLL.md §10): what was asked for, what was decided, and what each person has left of the
 * year's paid leave.
 *
 * Approving a request writes its days into AttendanceDay, days to come included. Those marks are the one truth: pay reads
 * them (an unpaid day lowers that month's pay by the store's rule) and so does the balance, so someone who turned up
 * after all is simply marked present. Weekly closed days and holidays inside the range are never leave days.
 * A month whose pay is posted is closed.
 */
import type { LeaveRequestStatus } from "@prisma/client";
import { prisma, type AppTransactionClient } from "../../config/prisma";
import { recordFinanceAudit, type FinanceActor } from "./finance-audit";
import { businessToday, getFinanceContext } from "./finance-context";
import { businessDateOf, dateColumn, financeError } from "./finance-values";
import { financeTransaction } from "./finance-tx";
import { closedDays, draftFollowsAttendance, employeeNumber, monthName, payRunNumber, unpaidDays } from "./payroll.service";

type LeaveType = "LEAVE" | "UNPAID_LEAVE";
const LEAVE_MARKS: LeaveType[] = ["LEAVE", "UNPAID_LEAVE"];
/** The longest leave one request can hold: a maternity leave fits, a wrong year doesn't. */
const MAX_SPAN_DAYS = 200;
const adminOf = (actor: FinanceActor) => (actor.type === "ADMIN" ? actor.adminId : null);

function datesBetween(from: string, to: string) {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}
const lockPay = (tx: AppTransactionClient, businessId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`finance-pay-run:${businessId}`}))`;

async function postedMonths(tx: AppTransactionClient, businessId: string, dates: string[]) {
  const months = [...new Set(dates.map((d) => d.slice(0, 7)))];
  const runs = await tx.payRun.findMany({ where: { businessId, periodKey: { in: months }, status: "POSTED" }, select: { periodKey: true, number: true }, orderBy: { periodKey: "asc" } });
  return new Map(runs.map((r) => [r.periodKey, r.number]));
}

/** Change marks with `write`; a draft pay run of any month touched follows at once. */
async function withDrafts(tx: AppTransactionClient, business: { id: string; baseCurrency: string }, dates: string[], actor: FinanceActor, write: () => Promise<void>) {
  const months = [...new Set(dates.map((d) => d.slice(0, 7)))];
  const was = new Map<string, Map<string, number>>();
  for (const m of months) was.set(m, await unpaidDays(tx, business.id, m));
  await write();
  for (const m of months) await draftFollowsAttendance(tx, business.id, m, was.get(m)!, await unpaidDays(tx, business.id, m), business.baseCurrency, actor);
}

async function leaveRule(tx: AppTransactionClient | typeof prisma, businessId: string) {
  const row = await tx.payrollRule.findUnique({ where: { businessId }, select: { paidLeaveDays: true, weeklyOffDays: true } });
  return { paidLeaveDays: row?.paidLeaveDays ?? null, weeklyOffDays: [...(row?.weeklyOffDays ?? [])].sort((a, b) => a - b) };
}

/** One year of leave: the rule, the holidays, each person's balance and every request that touches the year. */
export async function leaveYear(wanted?: number) {
  const { business } = await getFinanceContext();
  const today = businessToday(business);
  const year = wanted ?? Number(today.slice(0, 4));
  const from = dateColumn(`${year}-01-01`);
  const to = dateColumn(`${year}-12-31`);
  const [rule, holidays, people, marks, requests] = await Promise.all([
    leaveRule(prisma, business.id),
    prisma.storeHoliday.findMany({ where: { businessId: business.id, date: { gte: from, lte: to } }, orderBy: { date: "asc" } }),
    prisma.employee.findMany({ where: { businessId: business.id, joinDate: { lte: to }, OR: [{ leaveDate: null }, { leaveDate: { gte: from } }] }, select: { id: true, number: true, name: true, leaveDate: true }, orderBy: { number: "asc" } }),
    prisma.attendanceDay.findMany({ where: { businessId: business.id, status: { in: LEAVE_MARKS }, date: { gte: from, lte: to } }, select: { employeeId: true, status: true, date: true } }),
    prisma.leaveRequest.findMany({ where: { businessId: business.id, fromDate: { lte: to }, toDate: { gte: from } }, include: { employee: { select: { number: true, name: true } } }, orderBy: [{ fromDate: "desc" }, { createdAt: "desc" }] }),
  ]);
  return {
    year, today, rule,
    holidays: holidays.map((h) => ({ id: h.id, date: businessDateOf(h.date), name: h.name })),
    people: people.map((p) => {
      const mine = marks.filter((m) => m.employeeId === p.id);
      const paid = mine.filter((m) => m.status === "LEAVE");
      const taken = paid.filter((m) => businessDateOf(m.date) <= today).length;
      return {
        employeeId: p.id, number: employeeNumber(p.number), name: p.name, working: !p.leaveDate || businessDateOf(p.leaveDate) >= today,
        taken, booked: paid.length - taken, unpaid: mine.length - paid.length,
        left: rule.paidLeaveDays === null ? null : rule.paidLeaveDays - paid.length,
      };
    }),
    requests: requests.map((r) => ({
      id: r.id, employeeId: r.employeeId, number: employeeNumber(r.employee.number), name: r.employee.name, type: r.type as LeaveType,
      fromDate: businessDateOf(r.fromDate), toDate: businessDateOf(r.toDate), days: r.days, reason: r.reason, status: r.status as LeaveRequestStatus,
    })),
  };
}

async function approveInTx(tx: AppTransactionClient, business: { id: string; baseCurrency: string }, row: { id: string; employeeId: string; type: string; fromDate: Date; toDate: Date }, actor: FinanceActor) {
  const from = businessDateOf(row.fromDate);
  const to = businessDateOf(row.toDate);
  const employee = await tx.employee.findUniqueOrThrow({ where: { id: row.employeeId }, select: { name: true, joinDate: true, leaveDate: true } });
  if (businessDateOf(employee.joinDate) > from || (employee.leaveDate && businessDateOf(employee.leaveDate) < to)) throw financeError(409, "NOT_EMPLOYED_ON_DAY", `${employee.name} doesn't work here on all of those days`);
  const closed = await closedDays(tx, business.id, from, to);
  const dates = datesBetween(from, to).filter((d) => !closed.has(d));
  if (!dates.length) throw financeError(400, "LEAVE_ALL_CLOSED", "The store is closed on all of those days, so no leave is needed");
  const [month, number] = [...(await postedMonths(tx, business.id, dates))][0] ?? [];
  if (month) throw financeError(409, "PAY_RUN_POSTED", `Pay for ${monthName(month)} is already posted (${payRunNumber(number!)}), so its days can't change`);
  await withDrafts(tx, business, dates, actor, async () => {
    for (const d of dates) {
      const mark = { status: row.type as LeaveType, markedByAdminId: adminOf(actor) };
      await tx.attendanceDay.upsert({ where: { employeeId_date: { employeeId: row.employeeId, date: dateColumn(d) } }, create: { businessId: business.id, employeeId: row.employeeId, date: dateColumn(d), ...mark }, update: mark });
    }
  });
  await tx.leaveRequest.update({ where: { id: row.id }, data: { status: "APPROVED", days: dates.length, decidedAt: new Date(), decidedByAdminId: adminOf(actor) } });
  await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.leave_approve", entityType: "LeaveRequest", entityId: row.id, after: { type: row.type, from, to, days: dates.length } });
}

export async function askLeave(input: { employeeId: string; type: LeaveType; fromDate: string; toDate: string; reason?: string | null; approve?: boolean }, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  const dates = datesBetween(input.fromDate, input.toDate);
  if (dates.length > MAX_SPAN_DAYS) throw financeError(400, "LEAVE_TOO_LONG", `One leave can be up to ${MAX_SPAN_DAYS} days. Check the dates`);
  return financeTransaction(async (tx) => {
    await lockPay(tx, business.id);
    const employee = await tx.employee.findFirst({ where: { id: input.employeeId, businessId: business.id }, select: { name: true, joinDate: true, leaveDate: true } });
    if (!employee) throw financeError(404, "EMPLOYEE_NOT_FOUND", "Employee not found");
    if (businessDateOf(employee.joinDate) > input.fromDate || (employee.leaveDate && businessDateOf(employee.leaveDate) < input.toDate)) throw financeError(409, "NOT_EMPLOYED_ON_DAY", `${employee.name} doesn't work here on all of those days`);
    const other = await tx.leaveRequest.findFirst({ where: { employeeId: input.employeeId, status: { in: ["PENDING", "APPROVED"] }, fromDate: { lte: dateColumn(input.toDate) }, toDate: { gte: dateColumn(input.fromDate) } } });
    if (other) throw financeError(409, "LEAVE_OVERLAP", `${employee.name} already has leave from ${businessDateOf(other.fromDate)} to ${businessDateOf(other.toDate)}`);
    const closed = await closedDays(tx, business.id, input.fromDate, input.toDate);
    const days = dates.filter((d) => !closed.has(d)).length;
    if (!days) throw financeError(400, "LEAVE_ALL_CLOSED", "The store is closed on all of those days, so no leave is needed");
    const row = await tx.leaveRequest.create({ data: { businessId: business.id, employeeId: input.employeeId, type: input.type, fromDate: dateColumn(input.fromDate), toDate: dateColumn(input.toDate), days, reason: input.reason || null, createdByAdminId: adminOf(actor) } });
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.leave_ask", entityType: "LeaveRequest", entityId: row.id, after: { type: row.type, from: input.fromDate, to: input.toDate, days } });
    if (input.approve) await approveInTx(tx, business, row, actor);
    return { id: row.id, days, status: (input.approve ? "APPROVED" : "PENDING") as LeaveRequestStatus };
  });
}

/** Approve or refuse a waiting request, or cancel one. Cancelling an approved leave takes its marks off; days in a month
 * whose pay is posted were paid as leave and stay, so the leave then ends with that month. */
export async function decideLeave(id: string, decision: "APPROVE" | "REFUSE" | "CANCEL", actor: FinanceActor) {
  const { business } = await getFinanceContext();
  return financeTransaction(async (tx) => {
    await lockPay(tx, business.id);
    const row = await tx.leaveRequest.findFirst({ where: { id, businessId: business.id } });
    if (!row) throw financeError(404, "LEAVE_NOT_FOUND", "This leave isn't here any more");
    if (row.status !== "PENDING" && !(row.status === "APPROVED" && decision === "CANCEL")) throw financeError(409, "LEAVE_DECIDED", `This leave is already ${row.status.toLowerCase()}`);
    if (decision === "APPROVE") {
      await approveInTx(tx, business, row, actor);
      return { id, status: "APPROVED" as LeaveRequestStatus };
    }
    const decided = { decidedAt: new Date(), decidedByAdminId: adminOf(actor) };
    if (row.status === "APPROVED") {
      const dates = datesBetween(businessDateOf(row.fromDate), businessDateOf(row.toDate));
      const posted = await postedMonths(tx, business.id, dates);
      const open = dates.filter((d) => !posted.has(d.slice(0, 7)));
      if (!open.length) throw financeError(409, "PAY_RUN_POSTED", "Pay for those days is already posted, so this leave can't be cancelled");
      await withDrafts(tx, business, open, actor, async () => {
        await tx.attendanceDay.deleteMany({ where: { employeeId: row.employeeId, status: row.type, date: { in: open.map(dateColumn) } } });
      });
      const kept = dates.filter((d) => posted.has(d.slice(0, 7)));
      if (kept.length) {
        const days = await tx.attendanceDay.count({ where: { employeeId: row.employeeId, status: row.type, date: { in: kept.map(dateColumn) } } });
        await tx.leaveRequest.update({ where: { id }, data: { fromDate: dateColumn(kept[0]!), toDate: dateColumn(kept[kept.length - 1]!), days, ...decided } });
        await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.leave_shorten", entityType: "LeaveRequest", entityId: id, before: { to: businessDateOf(row.toDate), days: row.days }, after: { to: kept[kept.length - 1]!, days } });
        return { id, status: "APPROVED" as LeaveRequestStatus };
      }
    }
    const status: LeaveRequestStatus = decision === "REFUSE" ? "REFUSED" : "CANCELLED";
    await tx.leaveRequest.update({ where: { id }, data: { status, ...decided } });
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: decision === "REFUSE" ? "payroll.leave_refuse" : "payroll.leave_cancel", entityType: "LeaveRequest", entityId: id, before: { status: row.status }, after: { status } });
    return { id, status };
  });
}

export async function updateLeaveRule(input: { paidLeaveDays?: number | null; weeklyOffDays?: number[] }, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  return financeTransaction(async (tx) => {
    const before = await leaveRule(tx, business.id);
    const after = { paidLeaveDays: input.paidLeaveDays === undefined ? before.paidLeaveDays : input.paidLeaveDays, weeklyOffDays: input.weeklyOffDays === undefined ? before.weeklyOffDays : [...new Set(input.weeklyOffDays)].sort((a, b) => a - b) };
    await tx.payrollRule.upsert({ where: { businessId: business.id }, create: { businessId: business.id, ...after }, update: after });
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.leave_rule_update", entityType: "PayrollRule", entityId: business.id, before, after });
    return after;
  });
}

/** Add a holiday. Leave already approved over that day gives the day back, unless that month's pay is posted. */
export async function addHoliday(input: { date: string; name: string }, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  const date = dateColumn(input.date);
  return financeTransaction(async (tx) => {
    await lockPay(tx, business.id);
    if (await tx.storeHoliday.findUnique({ where: { businessId_date: { businessId: business.id, date } } })) throw financeError(409, "HOLIDAY_EXISTS", "That day is already a holiday");
    const row = await tx.storeHoliday.create({ data: { businessId: business.id, date, name: input.name.trim() } });
    if (!(await postedMonths(tx, business.id, [input.date])).size) {
      const over = await tx.leaveRequest.findMany({ where: { businessId: business.id, status: "APPROVED", fromDate: { lte: date }, toDate: { gte: date } } });
      await withDrafts(tx, business, [input.date], actor, async () => {
        for (const r of over) {
          const gone = await tx.attendanceDay.deleteMany({ where: { employeeId: r.employeeId, date, status: r.type } });
          if (gone.count) await tx.leaveRequest.update({ where: { id: r.id }, data: { days: { decrement: 1 } } });
        }
      });
    }
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.holiday_add", entityType: "StoreHoliday", entityId: row.id, after: { date: input.date, name: row.name } });
    return { id: row.id, date: input.date, name: row.name };
  });
}

export async function removeHoliday(id: string, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  await financeTransaction(async (tx) => {
    const row = await tx.storeHoliday.findFirst({ where: { id, businessId: business.id } });
    if (!row) throw financeError(404, "HOLIDAY_NOT_FOUND", "This holiday isn't here any more");
    await tx.storeHoliday.delete({ where: { id } });
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.holiday_remove", entityType: "StoreHoliday", entityId: id, before: { date: businessDateOf(row.date), name: row.name } });
  });
}
