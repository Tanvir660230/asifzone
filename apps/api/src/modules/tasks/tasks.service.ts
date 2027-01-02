import { addDays, businessDate, businessDayStartUtc, type AdminRoleName } from "@clothing-brand/shared";
import { can, type AdminIdentity } from "../../domain/auth/authorization";
import type { AdminRole, Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { storeContext } from "../../domain/metrics/store-time";
import { AppError } from "../../lib/app-error";

/**
 * My work (ERP redesign 2026-12-17, docs/ERP_REDESIGN_BLUEPRINT_2026-12-17.md §2.4): a follow-up with an owner and a due
 * day, on an order, a customer, a supplier — or on nothing. Odoo calls them activities: one list of what is yours,
 * overdue first, done with one tap, moved to tomorrow with one tap.
 *
 * Whose is it: the named person; else everyone with the named role; else anyone. The owner and managers can list
 * everybody's; everyone can list a record's tasks (they're on the page they're working on).
 */
export type TaskActor = AdminIdentity;

/** PRODUCT and LEAD come from rules only (docs/RULES.md). */
export type TaskSubjectType = "ORDER" | "CUSTOMER" | "SUPPLIER" | "PRODUCT" | "LEAD";

export interface TaskInput {
  title: string;
  note?: string | null;
  dueAt: Date;
  assigneeId?: string | null;
  role?: AdminRoleName | null;
  subjectType?: TaskSubjectType | null;
  subjectId?: string | null;
  subjectLabel?: string | null;
}

/** Whoever decides on escalated calls (owner, manager) oversees the team's work too; whoever runs the team can delete any task. */
const seesEveryone = (actor: TaskActor) => can(actor, "orders.escalations");
const deletesAny = (actor: TaskActor) => can(actor, "users.manage");

const taskSelect = {
  id: true,
  title: true,
  note: true,
  dueAt: true,
  assigneeId: true,
  role: true,
  subjectType: true,
  subjectId: true,
  subjectLabel: true,
  doneAt: true,
  doneById: true,
  createdById: true,
  createdAt: true,
  assignee: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.WorkTaskSelect;

export type WorkTaskView = Prisma.WorkTaskGetPayload<{ select: typeof taskSelect }>;

function mineWhere(actor: TaskActor): Prisma.WorkTaskWhereInput {
  return { OR: [{ assigneeId: actor.adminId }, { assigneeId: null, role: actor.role as AdminRole }, { assigneeId: null, role: null }] };
}

/** End of a store day: a task "for today" is late only once the day is over. */
async function endOfDay(daysFromToday: number, now = new Date()): Promise<Date> {
  const { timezone } = await storeContext();
  const today = businessDate(now, timezone);
  return new Date(businessDayStartUtc(addDays(today, daysFromToday + 1), timezone).getTime() - 60_000);
}

export async function listTasks(
  q: { scope: "mine" | "all"; subjectType?: TaskSubjectType; subjectId?: string; assigneeId?: string },
  actor: TaskActor,
): Promise<{ open: WorkTaskView[]; done: WorkTaskView[]; dueNow: number }> {
  const onRecord = Boolean(q.subjectType && q.subjectId);
  if (q.scope === "all" && !onRecord && !seesEveryone(actor)) throw AppError.forbidden("Only the owner and managers see everyone's tasks");
  const where: Prisma.WorkTaskWhereInput = {
    ...(onRecord ? { subjectType: q.subjectType, subjectId: q.subjectId } : {}),
    ...(q.scope === "mine" ? mineWhere(actor) : {}),
    ...(q.assigneeId ? { assigneeId: q.assigneeId } : {}),
  };
  const endToday = await endOfDay(0);
  const [open, done, dueNow] = await Promise.all([
    prisma.workTask.findMany({ where: { ...where, doneAt: null }, select: taskSelect, orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }], take: 300 }),
    prisma.workTask.findMany({ where: { ...where, doneAt: { not: null } }, select: taskSelect, orderBy: { doneAt: "desc" }, take: onRecord ? 20 : 30 }),
    prisma.workTask.count({ where: { ...where, doneAt: null, dueAt: { lte: endToday } } }),
  ]);
  return { open, done, dueNow };
}

/** How many of the actor's own tasks are due today or late — the bell and the menu badge. */
export async function myDueCount(actor: TaskActor): Promise<number> {
  return prisma.workTask.count({ where: { ...mineWhere(actor), doneAt: null, dueAt: { lte: await endOfDay(0) } } });
}

async function load(id: string) {
  const task = await prisma.workTask.findUnique({ where: { id }, select: taskSelect });
  if (!task) throw AppError.notFound("Task not found");
  return task;
}

export async function createTask(input: TaskInput, actor: TaskActor): Promise<WorkTaskView> {
  const title = input.title.trim();
  if (!title) throw AppError.badRequest("Write what needs doing");
  return prisma.workTask.create({
    data: {
      title,
      note: input.note?.trim() || null,
      dueAt: input.dueAt,
      assigneeId: input.assigneeId ?? null,
      role: input.assigneeId ? null : ((input.role ?? null) as AdminRole | null),
      subjectType: input.subjectType ?? null,
      subjectId: input.subjectType ? (input.subjectId ?? null) : null,
      subjectLabel: input.subjectType ? (input.subjectLabel ?? null) : null,
      createdById: actor.adminId,
    },
    select: taskSelect,
  });
}

export async function updateTask(id: string, patch: Partial<Pick<TaskInput, "title" | "note" | "dueAt" | "assigneeId" | "role">>, _actor: TaskActor): Promise<WorkTaskView> {
  await load(id);
  return prisma.workTask.update({
    where: { id },
    data: {
      ...(patch.title !== undefined ? { title: patch.title.trim() || undefined } : {}),
      ...(patch.note !== undefined ? { note: patch.note?.trim() || null } : {}),
      ...(patch.dueAt !== undefined ? { dueAt: patch.dueAt } : {}),
      ...(patch.assigneeId !== undefined ? { assigneeId: patch.assigneeId, ...(patch.assigneeId ? { role: null } : {}) } : {}),
      ...(patch.role !== undefined && !patch.assigneeId ? { role: patch.role as AdminRole | null } : {}),
    },
    select: taskSelect,
  });
}

export async function rescheduleTask(id: string, when: "today" | "tomorrow" | "next_week", actor: TaskActor): Promise<WorkTaskView> {
  const days = when === "today" ? 0 : when === "tomorrow" ? 1 : 7;
  return updateTask(id, { dueAt: await endOfDay(days) }, actor);
}

export async function completeTask(id: string, actor: TaskActor): Promise<WorkTaskView> {
  const task = await load(id);
  if (task.doneAt) return task;
  return prisma.workTask.update({ where: { id }, data: { doneAt: new Date(), doneById: actor.adminId }, select: taskSelect });
}

export async function reopenTask(id: string, _actor: TaskActor): Promise<WorkTaskView> {
  await load(id);
  return prisma.workTask.update({ where: { id }, data: { doneAt: null, doneById: null }, select: taskSelect });
}

export async function deleteTask(id: string, actor: TaskActor): Promise<void> {
  const task = await load(id);
  if (task.createdById !== actor.adminId && !deletesAny(actor)) throw AppError.forbidden("Only whoever made this task, or the owner, can delete it");
  await prisma.workTask.delete({ where: { id } });
}

/** Due-day choices for a new task, as the people who add them say it. */
export async function dueFor(when: "today" | "tomorrow" | "next_week"): Promise<Date> {
  return endOfDay(when === "today" ? 0 : when === "tomorrow" ? 1 : 7);
}

/** Who a task can be given to: the active team, names only (everyone signed in may hand a task over). */
export async function taskPeople(): Promise<Array<{ id: string; name: string; role: AdminRoleName }>> {
  const rows = await prisma.adminUser.findMany({ where: { isActive: true }, select: { id: true, name: true, role: true }, orderBy: { name: "asc" } });
  return rows.map((r) => ({ id: r.id, name: r.name, role: r.role as AdminRoleName }));
}
