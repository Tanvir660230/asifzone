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

// Staff leave: a request is asked for and decided; approving it marks its days, days to come included, and the marks are
// what pay and the year's balance read. Closed days inside a leave are not leave days.

const CSRF = "vitest-csrf";
let admin = "";
let staff = "";
let rahim = "";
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
const ask = (body: object) => api().post("/payroll/leave", { employeeId: rahim, type: "LEAVE", ...body });
const mine = async (year: number) => (await api().get(`/payroll/leave?year=${year}`)).body.people.find((p: { employeeId: string }) => p.employeeId === rahim);
const marks = async () => (await prisma.attendanceDay.findMany({ where: { employeeId: rahim }, orderBy: { date: "asc" } })).map((m) => `${m.date.toISOString().slice(0, 10)} ${m.status}`);
const slip = (run: { payslips: Array<{ employee: { id: string }; daysPayable: number }> }) => run.payslips.find((s) => s.employee.id === rahim)!;

beforeAll(async () => {
  await purgeFinanceTables();
  admin = await ownerId();
  const OWNER: FinanceActor = { type: "ADMIN", adminId: admin, label: "owner@test", permissions: [...PERMISSIONS] };
  await ensureCommerceAccounting(OWNER);
  await updateBusinessSettings({ openingDate: "2026-01-01", reason: "books start" }, OWNER);
  staff = (await prisma.adminUser.create({ data: { name: "Leave staff", email: `leave-${RUN}@example.com`, passwordHash: await bcrypt.hash("x", 4), role: "STAFF" } })).id;
  rahim = (await api().post("/payroll/employees", { name: `Rahim ${RUN}`, joinDate: "2026-02-01", basicSalary: 15000 })).body.id;
});

afterAll(async () => {
  await purgeFinanceTables();
  await prisma.adminUser.delete({ where: { id: staff } }).catch(() => undefined);
});

describe("Staff leave", () => {
  it("sets no number of paid days until the owner does", async () => {
    expect(await mine(2026)).toMatchObject({ taken: 0, booked: 0, left: null });
    const rule = await api().patch("/payroll/leave-rule", { paidLeaveDays: 10, weeklyOffDays: [5] });
    expect(rule.status, JSON.stringify(rule.body)).toBe(200);
    expect(rule.body).toEqual({ paidLeaveDays: 10, weeklyOffDays: [5] });
    expect(await mine(2026)).toMatchObject({ left: 10 });
    // the attendance rule is its own and unchanged
    expect((await api().get("/payroll/attendance/summary?month=2026-03")).body.rule).toEqual({ absentCutsPay: false, unpaidLeaveCutsPay: true });
  });

  it("a waiting request marks nothing; approving it marks its days without the closed ones", async () => {
    expect((await api().post("/payroll/holidays", { date: "2026-03-26", name: "Independence Day" })).status).toBe(201);
    // Wed 25 – Sun 29 March 2026: Thu 26 is a holiday, Fri 27 the weekly day off → 3 days
    const r = await ask({ fromDate: "2026-03-25", toDate: "2026-03-29", reason: "Family" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({ days: 3, status: "PENDING" });
    expect(await marks()).toEqual([]);
    expect((await api().post(`/payroll/leave/${r.body.id}/decision`, { decision: "APPROVE" })).body).toMatchObject({ status: "APPROVED" });
    expect(await marks()).toEqual(["2026-03-25 LEAVE", "2026-03-28 LEAVE", "2026-03-29 LEAVE"]);
    expect(await mine(2026)).toMatchObject({ taken: 3, booked: 0, left: 7 });
    expect((await api().post(`/payroll/leave/${r.body.id}/decision`, { decision: "REFUSE" })).status).toBe(409);
  });

  it("days to come count as booked, and the year after has its own days", async () => {
    const year = new Date().getUTCFullYear() + 1;
    // Mon – Wed of a week far ahead, whatever the year
    const monday = new Date(Date.UTC(year, 5, 1));
    while (monday.getUTCDay() !== 1) monday.setUTCDate(monday.getUTCDate() + 1);
    const day = (n: number) => new Date(monday.getTime() + n * 86_400_000).toISOString().slice(0, 10);
    const r = await ask({ fromDate: day(0), toDate: day(2), approve: true });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(await mine(year)).toMatchObject({ taken: 0, booked: 3, left: 7 });
    // a holiday named later gives the day back
    expect((await api().post("/payroll/holidays", { date: day(1), name: "Eid" })).status).toBe(201);
    expect(await mine(year)).toMatchObject({ booked: 2, left: 8 });
    expect((await api().post(`/payroll/leave/${r.body.id}/decision`, { decision: "CANCEL" })).body).toMatchObject({ status: "CANCELLED" });
    expect(await mine(year)).toMatchObject({ booked: 0, left: 10 });
  });

  it("refuses an overlap, a range the store is closed for, days before they joined and a backwards range", async () => {
    expect((await ask({ fromDate: "2026-03-29", toDate: "2026-03-30" })).status).toBe(409);
    expect((await ask({ fromDate: "2026-04-03", toDate: "2026-04-03" })).status).toBe(400);
    expect((await ask({ fromDate: "2026-01-20", toDate: "2026-02-03" })).status).toBe(409);
    expect((await ask({ fromDate: "2026-04-10", toDate: "2026-04-08" })).status).toBe(400);
  });

  it("unpaid leave lowers a draft payslip at once, and cancelling puts it back", async () => {
    const run = await api().post("/payroll/runs", { periodKey: "2026-05" });
    expect(run.status, JSON.stringify(run.body)).toBe(201);
    expect(slip(run.body).daysPayable).toBe(31);
    const r = await ask({ type: "UNPAID_LEAVE", fromDate: "2026-05-04", toDate: "2026-05-05", approve: true });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(slip((await api().get(`/payroll/runs/${run.body.id}`)).body).daysPayable).toBe(29);
    expect(await mine(2026)).toMatchObject({ unpaid: 2, left: 7 });
    await api().post(`/payroll/leave/${r.body.id}/decision`, { decision: "CANCEL" });
    expect(slip((await api().get(`/payroll/runs/${run.body.id}`)).body).daysPayable).toBe(31);
  });

  it("a leave running past a posted month keeps the paid part when it is cancelled", async () => {
    // Sun 31 May – Tue 2 June 2026
    const r = await ask({ fromDate: "2026-05-31", toDate: "2026-06-02", approve: true });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const runs = (await prisma.payRun.findMany({ select: { id: true, periodKey: true } }));
    const may = runs.find((x) => x.periodKey === "2026-05")!;
    const post = await api().post(`/payroll/runs/${may.id}/post`);
    expect(post.status, JSON.stringify(post.body)).toBe(200);
    expect((await ask({ fromDate: "2026-05-12", toDate: "2026-05-12", approve: true })).status).toBe(409);
    await api().post(`/payroll/leave/${r.body.id}/decision`, { decision: "CANCEL" });
    const after = (await api().get("/payroll/leave?year=2026")).body.requests.find((x: { id: string }) => x.id === r.body.id);
    expect(after).toMatchObject({ status: "APPROVED", fromDate: "2026-05-31", toDate: "2026-05-31", days: 1 });
    expect((await api().post(`/payroll/leave/${r.body.id}/decision`, { decision: "CANCEL" })).status).toBe(409);
  });

  it("a closed day is named on the attendance page and isn't a day someone forgot to mark", async () => {
    expect((await api().get("/payroll/attendance?date=2026-03-26")).body).toMatchObject({ closed: "Independence Day" });
    expect((await api().get("/payroll/attendance?date=2026-03-27")).body).toMatchObject({ closed: "Weekly day off" });
    expect((await api().get("/payroll/attendance?date=2026-03-28")).body).toMatchObject({ closed: null });
    // March: 31 days − 4 Fridays − the holiday − 3 on leave
    expect((await api().get("/payroll/attendance/summary?month=2026-03")).body.people[0]).toMatchObject({ leave: 3, unmarked: 23 });
  });

  it("someone who leaves no longer has leave after their last day", async () => {
    const r = await ask({ type: "UNPAID_LEAVE", fromDate: "2026-08-10", toDate: "2026-08-12", approve: true });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    // Mon 3 – Thu 6 August: they leave on the 5th, while on this one
    const running = await ask({ fromDate: "2026-08-03", toDate: "2026-08-06", approve: true });
    expect(running.status, JSON.stringify(running.body)).toBe(201);
    expect((await api().patch(`/payroll/employees/${rahim}`, { leaveDate: "2026-08-05" })).status).toBe(200);
    expect((await marks()).filter((m) => m.startsWith("2026-08"))).toEqual(["2026-08-03 LEAVE", "2026-08-04 LEAVE", "2026-08-05 LEAVE"]);
    expect((await api().get("/payroll/leave?year=2026")).body.requests.find((x: { id: string }) => x.id === running.body.id)).toMatchObject({ status: "APPROVED", toDate: "2026-08-05", days: 3 });
    expect((await api().get("/payroll/leave?year=2026")).body.requests.find((x: { id: string }) => x.id === r.body.id)).toMatchObject({ status: "CANCELLED" });
  });

  it("is only for those who may see pay", async () => {
    expect((await agent(staff, "STAFF").get("/payroll/leave")).status).toBe(403);
    expect((await agent(staff, "STAFF").post("/payroll/holidays", { date: "2026-12-16", name: "Victory Day" })).status).toBe(403);
  });
});
