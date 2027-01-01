import { afterAll, beforeAll, describe, expect, it } from "vitest";
import bcrypt from "bcryptjs";
import request from "supertest";
import sharp from "sharp";
import { PERMISSIONS } from "@clothing-brand/shared";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { signAccessToken } from "../../lib/jwt";
import { ownerId, purgeFinanceTables, RUN } from "../../test-fixtures";
import { addPrivateFile } from "../files/private-files.service";
import type { FinanceActor } from "./finance-audit";
import { businessToday, getFinanceContext } from "./finance-context";
import { ensureCommerceAccounting } from "./commerce-setup.service";
import { updateBusinessSettings } from "./chart.service";

// The receipt of a cost (docs/FINANCE_ADD_COST.md): a photo kept with an expense, seen by who sees costs — while an
// employee's papers, in the same store of files, stay closed to them.

const CSRF = "vitest-csrf";
type Role = "OWNER" | "MANAGER" | "ACCOUNTANT" | "FINANCE_VIEWER" | "STAFF";
const ids: Partial<Record<Role, string>> = {};
const as = (role: Role) => {
  const cookie = [`access_token=${signAccessToken({ adminId: ids[role]!, role })}`, `csrf_token=${CSRF}`];
  const auth = (r: request.Test) => r.set("Cookie", cookie).set("X-CSRF-Token", CSRF);
  return {
    get: (url: string) => auth(request(app).get(`/api/v1/finance${url}`)),
    del: (url: string) => auth(request(app).delete(`/api/v1/finance${url}`)),
    post: (url: string, body: object, key: string) => auth(request(app).post(`/api/v1/finance${url}`)).set("Idempotency-Key", key).send(body),
    upload: (url: string, buffer: Buffer, name = "receipt.jpg", type = "image/jpeg") => auth(request(app).post(`/api/v1/finance${url}`)).attach("file", buffer, { filename: name, contentType: type }),
  };
};
const jpeg = () => sharp({ create: { width: 300, height: 400, channels: 3, background: { r: 240, g: 240, b: 230 } } }).jpeg().toBuffer();
let files = "";
let employeeFile = "";

beforeAll(async () => {
  await purgeFinanceTables();
  ids.OWNER = await ownerId();
  const OWNER: FinanceActor = { type: "ADMIN", adminId: ids.OWNER, label: "owner@test", permissions: [...PERMISSIONS] };
  await ensureCommerceAccounting(OWNER);
  await updateBusinessSettings({ openingDate: "2026-09-01", reason: "books start" }, OWNER);
  for (const role of ["MANAGER", "ACCOUNTANT", "FINANCE_VIEWER", "STAFF"] as const) {
    ids[role] = (await prisma.adminUser.create({ data: { name: `Receipt ${role}`, email: `receipt-${role.toLowerCase()}-${RUN}@example.com`, passwordHash: await bcrypt.hash("x", 4), role } })).id;
  }
  const bank = await as("OWNER").post("/financial-accounts", { kind: "BANK", name: `Bank CR ${RUN}` }, `cr-bank-${RUN}`);
  expect(bank.status, JSON.stringify(bank.body)).toBe(201);
  const cost = await as("OWNER").post("/costs", { kind: "OTHER", amount: 350, note: "Fan repair", paidFrom: { kind: "ACCOUNT", financialAccountId: bank.body.id } }, `cr-fan-${RUN}`);
  expect(cost.status, JSON.stringify(cost.body)).toBe(201);
  files = `/costs/${cost.body.cost.source}/${cost.body.cost.id}/files`;
  employeeFile = (await addPrivateFile({ ownerType: "EMPLOYEE", ownerId: `cr-emp-${RUN}`, kind: "NID_FRONT", originalName: "nid.jpg", buffer: await jpeg(), adminId: ids.OWNER })).id;
});

afterAll(async () => {
  await prisma.privateFile.deleteMany({ where: { OR: [{ ownerId: `cr-emp-${RUN}` }, { ownerType: { in: ["EXPENSE", "PREPAID_COST", "LANDED_COST"] } }] } });
  await purgeFinanceTables();
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: "receipt-", endsWith: `-${RUN}@example.com` } } });
});

describe("a cost's receipt", () => {
  it("is added to the cost, listed, and counted on Spending", async () => {
    expect((await as("OWNER").get(files)).body.files).toEqual([]);
    const up = await as("ACCOUNTANT").upload(files, await jpeg());
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    expect(up.body.file).toMatchObject({ kind: "RECEIPT", mimeType: "image/webp" });
    expect((await as("FINANCE_VIEWER").get(files)).body.files).toHaveLength(1);
    const today = businessToday((await getFinanceContext()).business);
    const s = await as("OWNER").get(`/spending?from=${today}&to=${today}`);
    expect(s.body.days[0].rows.find((r: { title: string }) => r.title === "Fan repair").receipts).toBe(1);
  });

  it("is seen by who sees costs, changed by who may; an employee's paper stays closed to them", async () => {
    const id = (await as("OWNER").get(files)).body.files[0].id;
    for (const role of ["OWNER", "MANAGER", "ACCOUNTANT", "FINANCE_VIEWER"] as const) expect((await as(role).get(`/files/${id}`)).status, role).toBe(200);
    expect((await as("STAFF").get(`/files/${id}`)).status).toBe(403);
    expect((await as("STAFF").get(files)).status).toBe(403);
    expect((await as("FINANCE_VIEWER").upload(files, await jpeg())).status).toBe(403);
    for (const role of ["MANAGER", "ACCOUNTANT", "FINANCE_VIEWER"] as const) {
      expect((await as(role).get(`/files/${employeeFile}`)).status, role).toBe(403);
      expect((await as(role).del(`/files/${employeeFile}`)).status, role).toBe(403);
    }
    expect((await as("ACCOUNTANT").del(`/files/${id}`)).status).toBe(403);
    expect((await as("MANAGER").del(`/files/${id}`)).status).toBe(200);
    expect((await as("OWNER").get(files)).body.files).toEqual([]);
    expect((await as("OWNER").get(`/files/${employeeFile}`)).status).toBe(200);
  });

  it("refuses a file that isn't a picture or a PDF, and a cost that isn't there", async () => {
    expect((await as("OWNER").upload(files, Buffer.from("<script>alert(1)</script>"))).status).toBe(400);
    expect((await as("OWNER").upload("/costs/Expense/nope/files", await jpeg())).status).toBe(404);
    expect((await as("OWNER").upload(files.replace("Expense", "Employee"), await jpeg())).status).toBe(404);
  });
});
