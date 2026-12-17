import { permissionsForRole } from "@clothing-brand/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../config/prisma";
import { completeTask, createTask, deleteTask, listTasks, reopenTask, rescheduleTask, updateTask, type TaskActor } from "./tasks.service";

// My work (ERP redesign 2026-12-17): a follow-up with an owner and a due day, on any record or none.

const tag = `t${Date.now()}`;
let owner: TaskActor;
let staff: TaskActor;
let packer: TaskActor;

beforeAll(async () => {
  const mk = (role: "OWNER" | "STAFF") =>
    prisma.adminUser.create({ data: { name: `${tag} ${role}`, email: `${tag}-${role}-${Math.random().toString(36).slice(2)}@example.test`, passwordHash: "x", role } });
  const [o, s, p] = await Promise.all([mk("OWNER"), mk("STAFF"), mk("STAFF")]);
  owner = { adminId: o.id, role: "OWNER", permissions: permissionsForRole("OWNER") };
  staff = { adminId: s.id, role: "STAFF", permissions: permissionsForRole("STAFF") };
  packer = { adminId: p.id, role: "STAFF", permissions: permissionsForRole("STAFF") };
});

afterAll(async () => {
  await prisma.workTask.deleteMany({ where: { title: { startsWith: tag } } });
  await prisma.adminUser.deleteMany({ where: { name: { startsWith: tag } } });
});

const at = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d;
};

describe("My work", () => {
  it("a task for a person shows in their list and the owner's, not in another staff member's", async () => {
    const t = await createTask({ title: `${tag} call back Rahim`, dueAt: at(0), assigneeId: staff.adminId, subjectType: "ORDER", subjectId: "o1", subjectLabel: "ORD-1" }, owner);
    expect(t).toMatchObject({ assigneeId: staff.adminId, createdById: owner.adminId, doneAt: null });
    const mine = (await listTasks({ scope: "mine" }, staff)).open.map((x) => x.id);
    const theirs = (await listTasks({ scope: "mine" }, packer)).open.map((x) => x.id);
    const all = (await listTasks({ scope: "all" }, owner)).open.map((x) => x.id);
    expect(mine).toContain(t.id);
    expect(theirs).not.toContain(t.id);
    expect(all).toContain(t.id);
  });

  it("a task for a role (or no one) is everyone-with-that-role's, and staff can't list everybody's", async () => {
    const forStaff = await createTask({ title: `${tag} pack the gift box`, dueAt: at(1), role: "STAFF" }, owner);
    const anyone = await createTask({ title: `${tag} count the attar shelf`, dueAt: at(2) }, owner);
    const packerList = (await listTasks({ scope: "mine" }, packer)).open.map((x) => x.id);
    expect(packerList).toEqual(expect.arrayContaining([forStaff.id, anyone.id]));
    await expect(listTasks({ scope: "all" }, staff)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("tasks on a record list with it; done ones drop out of open and keep who finished them", async () => {
    const t = await createTask({ title: `${tag} send exchange`, dueAt: at(-1), subjectType: "CUSTOMER", subjectId: "c9", subjectLabel: "Rahim" }, staff);
    const onRecord = await listTasks({ scope: "all", subjectType: "CUSTOMER", subjectId: "c9" }, staff);
    expect(onRecord.open.map((x) => x.id)).toEqual([t.id]);
    const done = await completeTask(t.id, packer);
    expect(done).toMatchObject({ doneById: packer.adminId });
    expect(done.doneAt).not.toBeNull();
    const after = await listTasks({ scope: "all", subjectType: "CUSTOMER", subjectId: "c9" }, staff);
    expect(after.open).toEqual([]);
    expect(after.done.map((x) => x.id)).toEqual([t.id]);
    expect((await reopenTask(t.id, staff)).doneAt).toBeNull();
  });

  it("reschedules to today, tomorrow or next week (end of that day), and edits", async () => {
    const t = await createTask({ title: `${tag} remind supplier`, dueAt: at(-3) }, owner);
    const tomorrow = await rescheduleTask(t.id, "tomorrow", owner);
    // The end of the store's tomorrow (Asia/Dhaka), which can be the runner's day after tomorrow in UTC between 18:00
    // and 24:00 UTC: more than a day and at most two days away, whatever the runner's clock says.
    const hoursAway = (tomorrow.dueAt.getTime() - Date.now()) / 3_600_000;
    expect(hoursAway).toBeGreaterThan(24);
    expect(hoursAway).toBeLessThanOrEqual(48);
    const nextWeek = await rescheduleTask(t.id, "next_week", owner);
    expect(Math.round((nextWeek.dueAt.getTime() - Date.now()) / 86_400_000)).toBeGreaterThanOrEqual(6);
    const edited = await updateTask(t.id, { title: `${tag} remind YG about the bill`, note: "after 4 pm" }, owner);
    expect(edited).toMatchObject({ title: `${tag} remind YG about the bill`, note: "after 4 pm" });
  });

  it("only the one who made it or the owner can delete a task", async () => {
    const t = await createTask({ title: `${tag} temp`, dueAt: at(0) }, staff);
    await expect(deleteTask(t.id, packer)).rejects.toMatchObject({ statusCode: 403 });
    await deleteTask(t.id, owner);
    expect(await prisma.workTask.findUnique({ where: { id: t.id } })).toBeNull();
  });

  it("open tasks come overdue first, then by due time; the count of what is due today or late is returned", async () => {
    const late = await createTask({ title: `${tag} late one`, dueAt: at(-2), assigneeId: packer.adminId }, owner);
    const later = await createTask({ title: `${tag} later one`, dueAt: at(5), assigneeId: packer.adminId }, owner);
    const list = await listTasks({ scope: "mine" }, packer);
    const ids = list.open.map((x) => x.id);
    expect(ids.indexOf(late.id)).toBeLessThan(ids.indexOf(later.id));
    expect(list.dueNow).toBeGreaterThanOrEqual(1);
  });
});
