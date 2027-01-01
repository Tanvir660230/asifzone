import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import { PERMISSIONS } from "@clothing-brand/shared";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { signAccessToken } from "../../lib/jwt";
import { ownerId, purgeFinanceTables, RUN } from "../../test-fixtures";
import type { FinanceActor } from "./finance-audit";
import { ensureCommerceAccounting } from "./commerce-setup.service";
import { updateBusinessSettings } from "./chart.service";

// Human-use track step 4 (consultation 13): attendance is one tap per person per day — present, absent, leave, unpaid
// leave. Which of those lower the month's pay is the store's own rule, changed in the admin: unpaid leave does by
// default, an absent day only when the owner switches that on.

const CSRF = "vitest-csrf";
let OWNER: FinanceActor;
let admin = "";
let staff = "";
const agent = (adminId: string, role: "OWNER" | "STAFF") => {
  const cookie = [`access_token=${signAccessToken({ adminId, role })}`, `csrf_token=${CSRF}`];
  const auth = (r: request.Test) => r.set("Cookie", cookie).set("X-CSRF-Token", CSRF);
  return {
    get: (url: string) => auth(request(app).get(`/api/v1/finance${url}`)),
    post: (url: string, body: object = {}) => auth(request(app).post(`/api/v1/finance${url}`)).send(body),
    put: (url: string, body: object = {}) => auth(request(app).put(`/api/v1/finance${url}`)).send(body),
    patch: (url: string, body: object = {}) => auth(request(app).patch(`/api/v1/finance${url}`)).send(body),
    del: (url: string) => auth(request(app).delete(`/api/v1/finance${url}`)),
  };
};
const api = () => agent(admin, "OWNER");
type Slip = { employee: { id: string }; daysPayable: number; gross: number };
const slipOf = (run: { payslips: Slip[] }, employeeId: string) => run.payslips.find((s) => s.employee.id === employeeId)!;

beforeAll(async () => {
  await purgeFinanceTables();
  admin = await ownerId();
  OWNER = { type: "ADMIN", adminId: admin, label: "owner@test", permissions: [...PERMISSIONS] };
  await ensureCommerceAccounting(OWNER);
  await updateBusinessSettings({ openingDate: "2026-01-01", reason: "books start" }, OWNER);
  staff = (await prisma.adminUser.create({ data: { name: "Attendance staff", email: `attendance-${RUN}@example.com`, passwordHash: await bcrypt.hash("x", 4), role: "STAFF" } })).id;
});

afterAll(async () => {
  await purgeFinanceTables();
  await prisma.adminUser.delete({ where: { id: staff } }).catch(() => undefined);
});

describe("Attendance and leave", () => {
  let rahim = "";
  let karim = "";

  it("a day lists everyone working that day, and a tap marks them", async () => {
    rahim = (await api().post("/payroll/employees", { name: `Rahim ${RUN}`, joinDate: "2026-06-01", basicSalary: 15000 })).body.id;
    karim = (await api().post("/payroll/employees", { name: `Karim ${RUN}`, joinDate: "2026-11-10", basicSalary: 12000 })).body.id;
    const before = await api().get("/payroll/attendance?date=2026-11-03");
    expect(before.status, JSON.stringify(before.body)).toBe(200);
    // Karim joins on the 10th: he isn't on the list of the 3rd
    expect(before.body.people.map((p: { employeeId: string }) => p.employeeId)).toEqual([rahim]);
    expect(before.body.people[0]).toMatchObject({ status: null });
    const put = await api().put("/payroll/attendance", { date: "2026-11-03", marks: [{ employeeId: rahim, status: "ABSENT" }] });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    expect(put.body.people[0]).toMatchObject({ employeeId: rahim, status: "ABSENT" });
    // a second tap changes it; null clears it
    expect((await api().put("/payroll/attendance", { date: "2026-11-03", marks: [{ employeeId: rahim, status: "PRESENT" }] })).body.people[0]).toMatchObject({ status: "PRESENT" });
    expect((await api().put("/payroll/attendance", { date: "2026-11-03", marks: [{ employeeId: rahim, status: null }] })).body.people[0]).toMatchObject({ status: null });
  });

  it("refuses a day that hasn't come, and someone who doesn't work that day", async () => {
    expect((await api().put("/payroll/attendance", { date: "2099-01-01", marks: [{ employeeId: rahim, status: "PRESENT" }] })).status).toBe(400);
    expect((await api().put("/payroll/attendance", { date: "2026-11-03", marks: [{ employeeId: karim, status: "PRESENT" }] })).status).toBe(409);
  });

  it("the month adds up per person", async () => {
    const day = (date: string, status: string) => api().put("/payroll/attendance", { date, marks: [{ employeeId: rahim, status }] });
    await day("2026-11-03", "ABSENT");
    await day("2026-11-04", "UNPAID_LEAVE");
    await day("2026-11-05", "UNPAID_LEAVE");
    await day("2026-11-06", "LEAVE");
    await day("2026-11-07", "PRESENT");
    const r = await api().get("/payroll/attendance/summary?month=2026-11");
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.rule).toEqual({ absentCutsPay: false, unpaidLeaveCutsPay: true });
    expect(r.body.people.find((p: { employeeId: string }) => p.employeeId === rahim)).toMatchObject({ present: 1, absent: 1, leave: 1, unpaidLeave: 2, daysCut: 2 });
  });

  it("unpaid leave lowers that month's pay; an absent day only when the store's rule says so", async () => {
    const first = await api().post("/payroll/runs", { periodKey: "2026-11" });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(slipOf(first.body, rahim)).toMatchObject({ daysPayable: 28, gross: 14000 });
    expect((await api().del(`/payroll/runs/${first.body.id}`)).status).toBe(204);
    const rule = await api().patch("/payroll/attendance/rule", { absentCutsPay: true });
    expect(rule.status, JSON.stringify(rule.body)).toBe(200);
    expect(rule.body).toEqual({ absentCutsPay: true, unpaidLeaveCutsPay: true });
    const second = await api().post("/payroll/runs", { periodKey: "2026-11" });
    expect(slipOf(second.body, rahim)).toMatchObject({ daysPayable: 27, gross: 13500 });
    // Karim joined on the 10th: 21 days, nothing marked
    expect(slipOf(second.body, karim)).toMatchObject({ daysPayable: 21 });
    expect((await api().post(`/payroll/runs/${second.body.id}/post`)).status).toBe(200);
  });

  it("a month whose pay is posted can't be re-marked", async () => {
    expect((await api().put("/payroll/attendance", { date: "2026-11-03", marks: [{ employeeId: rahim, status: "PRESENT" }] })).status).toBe(409);
    expect((await api().put("/payroll/attendance", { date: "2026-12-01", marks: [{ employeeId: rahim, status: "PRESENT" }] })).status).toBe(200);
  });

  it("a mark made after the month's pay is drafted moves the draft payslip, and keeps what was set by hand", async () => {
    const dec = await api().post("/payroll/runs", { periodKey: "2026-12" });
    expect(dec.status, JSON.stringify(dec.body)).toBe(201);
    const slip = slipOf(dec.body, rahim) as Slip & { id: string; lines: Array<{ componentId: string; amount: number }> };
    expect(slip).toMatchObject({ daysPayable: 31, gross: 15000 });
    // a line set by hand on the draft: overtime of 700 on its own component
    const overtime = await api().post("/payroll/components", { name: `Overtime ${RUN}`, kind: "EARNING", calculation: "FIXED" });
    expect(overtime.status, JSON.stringify(overtime.body)).toBe(201);
    const edited = await api().patch(`/payroll/runs/${dec.body.id}/payslips/${slip.id}`, { lines: [...slip.lines.map((l) => ({ componentId: l.componentId, amount: l.amount })), { componentId: overtime.body.id, amount: 700 }] });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    const mark = (status: string | null) => api().put("/payroll/attendance", { date: "2026-12-02", marks: [{ employeeId: rahim, status }] });
    const now = async () => slipOf((await api().get(`/payroll/runs/${dec.body.id}`)).body, rahim);
    expect((await mark("UNPAID_LEAVE")).status).toBe(200);
    // 30 of 31 days of 15,000 = 14,516.13, and the overtime stays
    expect(await now()).toMatchObject({ daysPayable: 30, gross: 15216.13 });
    expect((await mark("PRESENT")).status).toBe(200);
    expect(await now()).toMatchObject({ daysPayable: 31, gross: 15700 });
    // the rule counts too: an absent day is cut while the rule is on, and comes back when it is switched off
    expect((await mark("ABSENT")).status).toBe(200);
    expect(await now()).toMatchObject({ daysPayable: 30, gross: 15216.13 });
    expect((await api().patch("/payroll/attendance/rule", { absentCutsPay: false })).status).toBe(200);
    expect(await now()).toMatchObject({ daysPayable: 31, gross: 15700 });
    expect((await mark(null)).status).toBe(200);
    expect(await now()).toMatchObject({ daysPayable: 31, gross: 15700 });
    expect((await api().del(`/payroll/runs/${dec.body.id}`)).status).toBe(204);
  });

  it("is closed to an admin who may not see payroll", async () => {
    const s = agent(staff, "STAFF");
    expect((await s.get("/payroll/attendance?date=2026-11-03")).status).toBe(403);
    expect((await s.put("/payroll/attendance", { date: "2026-12-01", marks: [{ employeeId: rahim, status: "PRESENT" }] })).status).toBe(403);
    expect((await s.patch("/payroll/attendance/rule", { absentCutsPay: false })).status).toBe(403);
  });
});
