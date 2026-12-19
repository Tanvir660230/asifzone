import { afterAll, beforeAll, describe, expect, it } from "vitest";
import bcrypt from "bcryptjs";
import request from "supertest";
import { prisma } from "../../config/prisma";
import { app } from "../../app";
import { signAccessToken } from "../../lib/jwt";
import { asOwner, ownerId, RUN } from "../../test-fixtures";

// Audit 2026-12-19: count how often each admin page is opened, owner-only to read, and never in the audit log.

const NODE = `test.usage-${RUN.toLowerCase().replace(/[^a-z0-9]/g, "")}`.slice(0, 80);
let staff: string;
const csrf = "usage-test-csrf";
const asStaff = (r: request.Test) =>
  r.set("Cookie", [`access_token=${signAccessToken({ adminId: staff, role: "STAFF" })}`, `csrf_token=${csrf}`]).set("X-CSRF-Token", csrf);

beforeAll(async () => {
  staff = (await prisma.adminUser.create({ data: { name: "usage staff", email: `usage-${RUN}@example.com`, passwordHash: await bcrypt.hash("x", 4), role: "STAFF" } })).id;
});

afterAll(async () => {
  await prisma.adminPageView.deleteMany({ where: { nodeId: NODE } });
  await prisma.adminUser.deleteMany({ where: { id: staff } });
  await prisma.$disconnect();
});

describe("admin page usage", () => {
  it("counts opens per page and person, and keeps them out of the audit log", async () => {
    const owner = await asOwner();
    const auditBefore = await prisma.auditLog.count({ where: { entityType: "admin-usage" } });

    expect((await owner.post("/api/admin-usage/views", { nodeId: NODE })).status).toBe(204);
    expect((await owner.post("/api/admin-usage/views", { nodeId: NODE })).status).toBe(204);
    expect((await asStaff(request(app).post("/api/admin-usage/views")).send({ nodeId: NODE })).status).toBe(204);

    const usage = await owner.get("/api/admin-usage?days=7");
    expect(usage.status).toBe(200);
    const row = usage.body.pages.find((p: { nodeId: string }) => p.nodeId === NODE);
    expect(row).toMatchObject({ opens: 3, people: 2 });
    expect(await prisma.adminPageView.count({ where: { nodeId: NODE, adminId: await ownerId() } })).toBe(1);

    expect(await prisma.auditLog.count({ where: { entityType: "admin-usage" } })).toBe(auditBefore);
  });

  it("only the owner reads it; a bad page id is refused; signed-out is refused", async () => {
    expect((await asStaff(request(app).get("/api/admin-usage"))).status).toBe(403);
    const owner = await asOwner();
    expect((await owner.post("/api/admin-usage/views", { nodeId: "Bad Id!" })).status).toBe(400);
    expect((await request(app).post("/api/admin-usage/views").send({ nodeId: NODE })).status).toBeGreaterThanOrEqual(401);
  });
});
