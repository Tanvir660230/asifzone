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

// Human-use track step 3 (docs/project/ERP_DESIGN_PROGRAMME.md, consultation 13): a bonus or a one-time deduction is its
// own record for one person and one month. It enters that month's payslip by itself, never changes the monthly salary,
// and can't be added to or taken out of a month whose pay is already posted.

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
    patch: (url: string, body: object = {}) => auth(request(app).patch(`/api/v1/finance${url}`)).send(body),
    del: (url: string) => auth(request(app).delete(`/api/v1/finance${url}`)),
  };
};
const api = () => agent(admin, "OWNER");
type Slip = { id: string; employee: { id: string }; gross: number; deductions: number; net: number; lines: Array<{ name: string; kind: string; amount: number }> };
const slipOf = (run: { payslips: Slip[] }, employeeId: string) => run.payslips.find((s) => s.employee.id === employeeId)!;

beforeAll(async () => {
  await purgeFinanceTables();
  admin = await ownerId();
  OWNER = { type: "ADMIN", adminId: admin, label: "owner@test", permissions: [...PERMISSIONS] };
  await ensureCommerceAccounting(OWNER);
  await updateBusinessSettings({ openingDate: "2026-01-01", reason: "books start" }, OWNER);
  staff = (await prisma.adminUser.create({ data: { name: "Adjust staff", email: `pay-adjust-${RUN}@example.com`, passwordHash: await bcrypt.hash("x", 4), role: "STAFF" } })).id;
});

afterAll(async () => {
  await purgeFinanceTables();
  await prisma.adminUser.delete({ where: { id: staff } }).catch(() => undefined);
});

describe("Bonus and one-time deduction", () => {
  let rahim = "";
  let karim = "";
  let bonus = "";
  let fine = "";
  let run = "";

  it("a bonus is kept for one person and one month, and the monthly salary stays as it was", async () => {
    rahim = (await api().post("/payroll/employees", { name: `Rahim ${RUN}`, joinDate: "2026-06-01", basicSalary: 15000 })).body.id;
    karim = (await api().post("/payroll/employees", { name: `Karim ${RUN}`, joinDate: "2026-06-01", basicSalary: 12000 })).body.id;
    const r = await api().post("/payroll/adjustments", { type: "BONUS", employeeId: rahim, amount: 2000, periodKey: "2026-11", note: "Good month" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.adjustments).toHaveLength(1);
    bonus = r.body.adjustments[0].id;
    expect(r.body.adjustments[0]).toMatchObject({ type: "BONUS", amount: 2000, periodKey: "2026-11", note: "Good month", state: "WAITING" });
    const one = (await api().get(`/payroll/employees/${rahim}`)).body;
    expect(one.employee.standard).toMatchObject({ gross: 15000, net: 15000 });
    expect(one.adjustments).toHaveLength(1);
    // the bonus has its own pay line, not the basic salary's
    const components = (await api().get("/payroll/components")).body.components as Array<{ name: string; isBasic: boolean; kind: string }>;
    expect(components.filter((c) => !c.isBasic && c.kind === "EARNING")).toHaveLength(1);
  });

  it("enters that month's payslip when the pay run is started — only for that person", async () => {
    const r = await api().post("/payroll/runs", { periodKey: "2026-11" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    run = r.body.id;
    expect(slipOf(r.body, rahim)).toMatchObject({ gross: 17000, net: 17000 });
    expect(slipOf(r.body, rahim).lines.map((l) => l.amount).sort((a, b) => a - b)).toEqual([2000, 15000]);
    expect(slipOf(r.body, karim)).toMatchObject({ gross: 12000, net: 12000 });
    const one = (await api().get(`/payroll/employees/${rahim}`)).body;
    expect(one.adjustments[0]).toMatchObject({ state: "IN_DRAFT" });
  });

  it("a deduction added while the month is a draft lowers that payslip at once", async () => {
    const r = await api().post("/payroll/adjustments", { type: "DEDUCTION", employeeId: rahim, amount: 500, periodKey: "2026-11", note: "Broken iron" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    fine = r.body.adjustments[0].id;
    expect(r.body.adjustments[0]).toMatchObject({ type: "DEDUCTION", state: "IN_DRAFT" });
    const slip = slipOf((await api().get(`/payroll/runs/${run}`)).body, rahim);
    expect(slip).toMatchObject({ gross: 17000, deductions: 500, net: 16500 });
  });

  it("stays on the payslip when the days paid are changed", async () => {
    const slip = slipOf((await api().get(`/payroll/runs/${run}`)).body, rahim);
    const r = await api().patch(`/payroll/runs/${run}/payslips/${slip.id}`, { daysPayable: 15 });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(slipOf(r.body, rahim)).toMatchObject({ gross: 9500, deductions: 500, net: 9000 });
    await api().patch(`/payroll/runs/${run}/payslips/${slip.id}`, { daysPayable: 30 });
  });

  it("a deduction larger than the pay is refused", async () => {
    const r = await api().post("/payroll/adjustments", { type: "DEDUCTION", employeeId: karim, amount: 50000, periodKey: "2026-11" });
    expect(r.status).toBe(400);
    expect((await api().get(`/payroll/employees/${karim}`)).body.adjustments).toHaveLength(0);
  });

  it("cancelling it takes it off the draft payslip", async () => {
    const r = await api().del(`/payroll/adjustments/${fine}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(slipOf((await api().get(`/payroll/runs/${run}`)).body, rahim)).toMatchObject({ gross: 17000, deductions: 0, net: 17000 });
    const list = (await api().get(`/payroll/employees/${rahim}`)).body.adjustments as Array<{ id: string; state: string }>;
    expect(list.find((a) => a.id === fine)).toMatchObject({ state: "CANCELLED" });
  });

  it("once the month is posted it can't be added to or cancelled", async () => {
    const posted = await api().post(`/payroll/runs/${run}/post`);
    expect(posted.status, JSON.stringify(posted.body)).toBe(200);
    const list = (await api().get(`/payroll/employees/${rahim}`)).body.adjustments as Array<{ id: string; state: string; run: string | null }>;
    expect(list.find((a) => a.id === bonus)).toMatchObject({ state: "POSTED", run: "PR-001" });
    expect((await api().post("/payroll/adjustments", { type: "BONUS", employeeId: rahim, amount: 100, periodKey: "2026-11" })).status).toBe(409);
    expect((await api().del(`/payroll/adjustments/${bonus}`)).status).toBe(409);
  });

  it("a bonus for everyone makes one record per person working that month", async () => {
    await api().post("/payroll/employees", { name: `Left ${RUN}`, joinDate: "2026-06-01", leaveDate: "2026-10-31", basicSalary: 9000 });
    const r = await api().post("/payroll/adjustments", { type: "BONUS", everyone: true, amount: 3000, periodKey: "2026-12", note: "Eid bonus" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.adjustments.map((a: { employeeId: string }) => a.employeeId).sort()).toEqual([rahim, karim].sort());
    const dec = await api().post("/payroll/runs", { periodKey: "2026-12" });
    expect(dec.status, JSON.stringify(dec.body)).toBe(201);
    expect(slipOf(dec.body, rahim)).toMatchObject({ gross: 18000 });
    expect(slipOf(dec.body, karim)).toMatchObject({ gross: 15000 });
  });

  it("is closed to an admin who may not see payroll", async () => {
    const s = agent(staff, "STAFF");
    expect((await s.post("/payroll/adjustments", { type: "BONUS", employeeId: rahim, amount: 100, periodKey: "2026-12" })).status).toBe(403);
    expect((await s.del(`/payroll/adjustments/${bonus}`)).status).toBe(403);
  });
});
