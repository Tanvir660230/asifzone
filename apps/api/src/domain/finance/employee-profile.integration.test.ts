import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import sharp from "sharp";
import { PERMISSIONS } from "@clothing-brand/shared";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { signAccessToken } from "../../lib/jwt";
import { ownerId, purgeFinanceTables, RUN } from "../../test-fixtures";
import type { FinanceActor } from "./finance-audit";
import { ensureCommerceAccounting } from "./commerce-setup.service";

// Human-use track step 2 (docs/project/ERP_HUMAN_AUDIT_2026-12-27.md §4): an employee has a profile — national ID number,
// address, emergency contact — and private papers (own photo, ID card front and back, contract). Papers are never public:
// they are read only through the API, by a signed-in admin who may see payroll, and each read of a paper is logged.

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
    upload: (url: string, fields: Record<string, string>, file: { buffer: Buffer; name: string; type: string }) => {
      const r = auth(request(app).post(`/api/v1/finance${url}`));
      for (const [k, v] of Object.entries(fields)) r.field(k, v);
      return r.attach("file", file.buffer, { filename: file.name, contentType: file.type });
    },
  };
};
const api = () => agent(admin, "OWNER");
const jpeg = () => sharp({ create: { width: 900, height: 600, channels: 3, background: { r: 200, g: 180, b: 160 } } }).jpeg().toBuffer();
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

beforeAll(async () => {
  await purgeFinanceTables();
  admin = await ownerId();
  OWNER = { type: "ADMIN", adminId: admin, label: "owner@test", permissions: [...PERMISSIONS] };
  await ensureCommerceAccounting(OWNER);
  staff = (await prisma.adminUser.create({ data: { name: "Profile staff", email: `emp-profile-${RUN}@example.com`, passwordHash: await bcrypt.hash("x", 4), role: "STAFF" } })).id;
});

afterAll(async () => {
  await prisma.privateFile.deleteMany({ where: { ownerType: "EMPLOYEE" } });
  await purgeFinanceTables();
  await prisma.adminUser.delete({ where: { id: staff } }).catch(() => undefined);
});

describe("Employee profile", () => {
  let id = "";

  it("is added with a name, a joining date and a salary — the basic salary component is made when the store has none", async () => {
    expect((await api().get("/payroll/components")).body.components).toHaveLength(0);
    const r = await api().post("/payroll/employees", { name: `Rahim ${RUN}`, joinDate: "2026-11-01", basicSalary: 15000 });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    id = r.body.id;
    expect(r.body.standard).toMatchObject({ gross: 15000, net: 15000 });
    const components = (await api().get("/payroll/components")).body.components;
    expect(components).toHaveLength(1);
    expect(components[0]).toMatchObject({ kind: "EARNING", isBasic: true, calculation: "FIXED" });
    // a second employee uses the same component
    const second = await api().post("/payroll/employees", { name: `Karim ${RUN}`, joinDate: "2026-11-01", basicSalary: 12000 });
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    expect((await api().get("/payroll/components")).body.components).toHaveLength(1);
  });

  it("keeps the national ID number, address and emergency contact, and gives them back on the employee's own page", async () => {
    const r = await api().patch(`/payroll/employees/${id}`, { nidNumber: " 1990 1234 5678 9 ", address: "House 4, Road 2, Mirpur", emergencyContactName: "Salma", emergencyContactPhone: "01700000002" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const one = await api().get(`/payroll/employees/${id}`);
    expect(one.status, JSON.stringify(one.body)).toBe(200);
    expect(one.body.employee).toMatchObject({ id, nidNumber: "1990123456789", address: "House 4, Road 2, Mirpur", emergencyContactName: "Salma", emergencyContactPhone: "01700000002", photoFileId: null });
    expect(one.body.files).toEqual([]);
    expect((await api().patch(`/payroll/employees/${id}`, { nidNumber: "12ab" })).status).toBe(400);
    expect((await api().patch(`/payroll/employees/${id}`, { nidNumber: "123456" })).status).toBe(400); // an ID number is 10, 13 or 17 digits
    expect((await api().get("/payroll/employees/nobody")).status).toBe(404);
  });

  it("takes a photo and ID card pictures: re-encoded, kept out of the public uploads, read back only through the API", async () => {
    const photo = await api().upload(`/payroll/employees/${id}/files`, { kind: "PHOTO" }, { buffer: await jpeg(), name: "me.jpg", type: "image/jpeg" });
    expect(photo.status, JSON.stringify(photo.body)).toBe(201);
    expect(photo.body.file).toMatchObject({ kind: "PHOTO", mimeType: "image/webp" });
    const front = await api().upload(`/payroll/employees/${id}/files`, { kind: "NID_FRONT" }, { buffer: await jpeg(), name: "nid front.jpg", type: "image/jpeg" });
    expect(front.status, JSON.stringify(front.body)).toBe(201);
    const one = (await api().get(`/payroll/employees/${id}`)).body;
    expect(one.employee.photoFileId).toBe(photo.body.file.id);
    expect(one.files.map((f: { kind: string }) => f.kind).sort()).toEqual(["NID_FRONT", "PHOTO"]);
    expect(JSON.stringify(one)).not.toContain("/uploads/");

    const read = await api().get(`/files/${front.body.file.id}`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on("data", (d: Buffer) => c.push(d)); res.on("end", () => cb(null, Buffer.concat(c))); });
    expect(read.status).toBe(200);
    expect(read.headers["content-type"]).toBe("image/webp");
    expect(read.headers["cache-control"]).toContain("no-store");
    expect(read.headers["x-content-type-options"]).toBe("nosniff");
    expect((await sharp(read.body as Buffer).metadata()).format).toBe("webp");
    // a new photo takes the old one's place; the ID card picture stays
    const again = await api().upload(`/payroll/employees/${id}/files`, { kind: "PHOTO" }, { buffer: await jpeg(), name: "me2.jpg", type: "image/jpeg" });
    expect(again.status).toBe(201);
    const after = (await api().get(`/payroll/employees/${id}`)).body;
    expect(after.employee.photoFileId).toBe(again.body.file.id);
    expect(after.files.filter((f: { kind: string }) => f.kind === "PHOTO")).toHaveLength(1);
    expect((await api().get(`/files/${photo.body.file.id}`)).status).toBe(404);
  });

  it("takes a contract as a PDF with its own label, and refuses what is not a picture or a PDF", async () => {
    const pdf = await api().upload(`/payroll/employees/${id}/files`, { kind: "CONTRACT", label: "Contract 2026" }, { buffer: PDF, name: "contract.pdf", type: "application/pdf" });
    expect(pdf.status, JSON.stringify(pdf.body)).toBe(201);
    expect(pdf.body.file).toMatchObject({ kind: "CONTRACT", label: "Contract 2026", mimeType: "application/pdf" });
    const fake = await api().upload(`/payroll/employees/${id}/files`, { kind: "OTHER" }, { buffer: Buffer.from("<script>alert(1)</script>"), name: "x.jpg", type: "image/jpeg" });
    expect(fake.status).toBe(400);
    const html = await api().upload(`/payroll/employees/${id}/files`, { kind: "OTHER" }, { buffer: Buffer.from("<html></html>"), name: "x.html", type: "text/html" });
    expect(html.status).toBe(400);
    const fakePdf = await api().upload(`/payroll/employees/${id}/files`, { kind: "CONTRACT" }, { buffer: Buffer.from("not a pdf"), name: "c.pdf", type: "application/pdf" });
    expect(fakePdf.status).toBe(400);
    expect((await api().upload(`/payroll/employees/${id}/files`, { kind: "PASSPORT" }, { buffer: PDF, name: "c.pdf", type: "application/pdf" })).status).toBe(400);
    expect((await api().upload(`/payroll/employees/nobody/files`, { kind: "OTHER" }, { buffer: PDF, name: "c.pdf", type: "application/pdf" })).status).toBe(404);
  });

  it("is closed to anyone who is not signed in or may not see payroll, and every read of a paper is logged", async () => {
    const files = (await api().get(`/payroll/employees/${id}`)).body.files as Array<{ id: string; kind: string }>;
    const contract = files.find((f) => f.kind === "CONTRACT")!;
    expect((await request(app).get(`/api/v1/finance/files/${contract.id}`)).status).toBe(401);
    const s = agent(staff, "STAFF");
    expect((await s.get(`/files/${contract.id}`)).status).toBe(403);
    expect((await s.get(`/payroll/employees/${id}`)).status).toBe(403);
    expect((await s.upload(`/payroll/employees/${id}/files`, { kind: "OTHER" }, { buffer: PDF, name: "c.pdf", type: "application/pdf" })).status).toBe(403);
    expect((await s.del(`/files/${contract.id}`)).status).toBe(403);

    const before = await prisma.auditLog.count({ where: { action: "private_file.view", entityId: contract.id } });
    expect((await api().get(`/files/${contract.id}`)).status).toBe(200);
    await expect.poll(() => prisma.auditLog.count({ where: { action: "private_file.view", entityId: contract.id } }), { timeout: 5000 }).toBe(before + 1);
  });

  it("removes a paper for good", async () => {
    const files = (await api().get(`/payroll/employees/${id}`)).body.files as Array<{ id: string; kind: string }>;
    const contract = files.find((f) => f.kind === "CONTRACT")!;
    expect((await api().del(`/files/${contract.id}`)).status).toBe(200);
    expect((await api().get(`/files/${contract.id}`)).status).toBe(404);
    expect(await prisma.privateFile.count({ where: { id: contract.id } })).toBe(0);
    expect((await api().get(`/payroll/employees/${id}`)).body.files.some((f: { id: string }) => f.id === contract.id)).toBe(false);
  });
});
