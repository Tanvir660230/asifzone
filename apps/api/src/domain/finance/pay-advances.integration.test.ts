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

// Human-use track step 3, second half (consultation 13): an advance or a loan is money given to an employee now and taken
// back from their pay — all at once or in monthly instalments from a first month. The money leaves a money account when
// it is given (Dr 1520 Employee advances); each month's payslip carries the instalment as a deduction that credits 1520;
// the balance is what is given less what posted pay runs took back.

const CSRF = "vitest-csrf";
let OWNER: FinanceActor;
let admin = "";
let staff = "";
let cash = "";
let key = 0;
const agent = (adminId: string, role: "OWNER" | "STAFF") => {
  const cookie = [`access_token=${signAccessToken({ adminId, role })}`, `csrf_token=${CSRF}`];
  const auth = (r: request.Test) => r.set("Cookie", cookie).set("X-CSRF-Token", CSRF).set("Idempotency-Key", `adv-${RUN}-${++key}`);
  return {
    get: (url: string) => auth(request(app).get(`/api/v1/finance${url}`)),
    post: (url: string, body: object = {}) => auth(request(app).post(`/api/v1/finance${url}`)).send(body),
    patch: (url: string, body: object = {}) => auth(request(app).patch(`/api/v1/finance${url}`)).send(body),
    put: (url: string, body: object = {}) => auth(request(app).put(`/api/v1/finance${url}`)).send(body),
    del: (url: string) => auth(request(app).delete(`/api/v1/finance${url}`)),
  };
};
const api = () => agent(admin, "OWNER");
type Slip = { id: string; employee: { id: string }; gross: number; deductions: number; net: number; lines: Array<{ componentId: string; name: string; kind: string; amount: number }> };
const slipOf = (run: { payslips: Slip[] }, employeeId: string) => run.payslips.find((s) => s.employee.id === employeeId)!;
const advancesOf = async (employeeId: string) => (await api().get(`/payroll/employees/${employeeId}`)).body.advances as Array<{ id: string; amount: number; repaid: number; inDraft: number; balance: number; status: string; instalment: number; firstPeriodKey: string }>;
const owedInBooks = async () => {
  const lines = await prisma.journalLine.findMany({ where: { account: { code: "1520" } } });
  return lines.reduce((t, l) => t + Number(l.debit) - Number(l.credit), 0);
};

beforeAll(async () => {
  await purgeFinanceTables();
  admin = await ownerId();
  OWNER = { type: "ADMIN", adminId: admin, label: "owner@test", permissions: [...PERMISSIONS] };
  await ensureCommerceAccounting(OWNER);
  await updateBusinessSettings({ openingDate: "2026-01-01", reason: "books start" }, OWNER);
  cash = (await api().post("/financial-accounts", { kind: "CASH", name: `Advance cash ${RUN}` })).body.id;
  const capital = ((await api().get("/accounts")).body.accounts as Array<{ id: string; code: string }>).find((a) => a.code === "3100")!.id;
  const lines = await api().put("/opening-balances/lines", { lines: [{ category: "CASH", financialAccountId: cash, side: "DEBIT", amount: 50000 }, { category: "CAPITAL", accountId: capital, side: "CREDIT", amount: 50000 }] });
  expect(lines.status, JSON.stringify(lines.body)).toBe(200);
  const posted = await api().post("/opening-balances/post");
  expect(posted.status, JSON.stringify(posted.body)).toBe(200);
  staff = (await prisma.adminUser.create({ data: { name: "Advance staff", email: `pay-advance-${RUN}@example.com`, passwordHash: await bcrypt.hash("x", 4), role: "STAFF" } })).id;
});

afterAll(async () => {
  await purgeFinanceTables();
  await prisma.adminUser.delete({ where: { id: staff } }).catch(() => undefined);
});

describe("Advance and loan", () => {
  let rahim = "";
  let karim = "";
  let nov = "";

  it("gives the money from an account now and keeps what is still owed", async () => {
    rahim = (await api().post("/payroll/employees", { name: `Rahim ${RUN}`, joinDate: "2026-06-01", basicSalary: 15000 })).body.id;
    karim = (await api().post("/payroll/employees", { name: `Karim ${RUN}`, joinDate: "2026-06-01", basicSalary: 12000 })).body.id;
    const r = await api().post("/payroll/advances", { employeeId: rahim, amount: 6000, fromFinancialAccountId: cash, givenOn: "2026-11-05", instalment: 2000, firstPeriodKey: "2026-11", note: "Sister's wedding" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({ amount: 6000, instalment: 2000, firstPeriodKey: "2026-11", repaid: 0, balance: 6000, status: "OWED", note: "Sister's wedding" });
    expect(await owedInBooks()).toBe(6000);
    // Karim's is taken back from December, in one go
    const k = await api().post("/payroll/advances", { employeeId: karim, amount: 1000, fromFinancialAccountId: cash, givenOn: "2026-11-10", firstPeriodKey: "2026-12" });
    expect(k.status, JSON.stringify(k.body)).toBe(201);
    expect(k.body).toMatchObject({ amount: 1000, instalment: 1000 });
    expect(await owedInBooks()).toBe(7000);
  });

  it("refuses an instalment larger than the advance, more money than the account holds, and an admin who may not see payroll", async () => {
    expect((await api().post("/payroll/advances", { employeeId: rahim, amount: 1000, fromFinancialAccountId: cash, instalment: 2000, firstPeriodKey: "2026-12" })).status).toBe(400);
    expect((await api().post("/payroll/advances", { employeeId: rahim, amount: 900000, fromFinancialAccountId: cash, firstPeriodKey: "2026-12" })).status).toBe(409);
    expect((await agent(staff, "STAFF").post("/payroll/advances", { employeeId: rahim, amount: 100, fromFinancialAccountId: cash, firstPeriodKey: "2026-12" })).status).toBe(403);
    expect(await advancesOf(rahim)).toHaveLength(1);
  });

  it("the month's payslip carries the instalment — from the advance's first month on", async () => {
    const r = await api().post("/payroll/runs", { periodKey: "2026-11" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    nov = r.body.id;
    expect(slipOf(r.body, rahim)).toMatchObject({ gross: 15000, deductions: 2000, net: 13000 });
    expect(slipOf(r.body, karim)).toMatchObject({ gross: 12000, deductions: 0, net: 12000 });
    // a draft doesn't lower what is owed yet
    expect((await advancesOf(rahim))[0]).toMatchObject({ repaid: 0, inDraft: 2000, balance: 6000 });
  });

  it("posting the month lowers what is owed, in the books too", async () => {
    const posted = await api().post(`/payroll/runs/${nov}/post`);
    expect(posted.status, JSON.stringify(posted.body)).toBe(200);
    expect((await advancesOf(rahim))[0]).toMatchObject({ repaid: 2000, inDraft: 0, balance: 4000, status: "OWED" });
    expect(await owedInBooks()).toBe(5000);
  });

  it("deleting a draft month frees its instalment", async () => {
    const dec = await api().post("/payroll/runs", { periodKey: "2026-12" });
    expect(dec.status, JSON.stringify(dec.body)).toBe(201);
    expect(slipOf(dec.body, karim)).toMatchObject({ deductions: 1000, net: 11000 });
    expect((await advancesOf(karim))[0]).toMatchObject({ inDraft: 1000 });
    expect((await api().del(`/payroll/runs/${dec.body.id}`)).status).toBe(204);
    expect((await advancesOf(karim))[0]).toMatchObject({ inDraft: 0, balance: 1000 });
  });

  it("more can be taken back in a month by hand, but never more than is owed; a cleared advance is done", async () => {
    const dec = (await api().post("/payroll/runs", { periodKey: "2026-12" })).body;
    const slip = slipOf(dec, rahim);
    const adv = slip.lines.find((l) => l.kind === "DEDUCTION")!;
    const withAdvance = (amount: number) => ({ lines: slip.lines.map((l) => ({ componentId: l.componentId, amount: l.componentId === adv.componentId ? amount : l.amount })) });
    expect((await api().patch(`/payroll/runs/${dec.id}/payslips/${slip.id}`, withAdvance(5000))).status).toBe(400);
    const ok = await api().patch(`/payroll/runs/${dec.id}/payslips/${slip.id}`, withAdvance(4000));
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(slipOf(ok.body, rahim)).toMatchObject({ deductions: 4000, net: 11000 });
    expect((await api().post(`/payroll/runs/${dec.id}/post`)).status).toBe(200);
    expect((await advancesOf(rahim))[0]).toMatchObject({ repaid: 6000, balance: 0, status: "REPAID" });
    expect((await advancesOf(karim))[0]).toMatchObject({ repaid: 1000, balance: 0, status: "REPAID" });
    expect(await owedInBooks()).toBe(0);
  });

  it("an advance given while the month's pay is a draft goes onto that draft payslip", async () => {
    const oct = await api().post("/payroll/runs", { periodKey: "2026-10" });
    expect(oct.status, JSON.stringify(oct.body)).toBe(201);
    expect(slipOf(oct.body, karim)).toMatchObject({ deductions: 0, net: 12000 });
    const now = async () => slipOf((await api().get(`/payroll/runs/${oct.body.id}`)).body, karim);
    // one that starts next month leaves this draft alone
    expect((await api().post("/payroll/advances", { employeeId: karim, amount: 900, fromFinancialAccountId: cash, givenOn: "2026-10-12", firstPeriodKey: "2026-11" })).status).toBe(201);
    expect(await now()).toMatchObject({ deductions: 0, net: 12000 });
    const given = await api().post("/payroll/advances", { employeeId: karim, amount: 1500, fromFinancialAccountId: cash, givenOn: "2026-10-15", instalment: 500, firstPeriodKey: "2026-10" });
    expect(given.status, JSON.stringify(given.body)).toBe(201);
    expect(given.body).toMatchObject({ inDraft: 500, balance: 1500 });
    expect(await now()).toMatchObject({ deductions: 500, net: 11500 });
    expect((await api().del(`/payroll/runs/${oct.body.id}`)).status).toBe(204);
  });
});
