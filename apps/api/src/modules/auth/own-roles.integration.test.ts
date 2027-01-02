import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { signAccessToken } from "../../lib/jwt";
import { asOwner } from "../../test-fixtures";
import { ringRecipients } from "../phone-calls/ring-alerts.service";

// Team › Roles (docs/OWN_ROLES.md): the owner makes a role, gives it, changes it and removes it; the API refuses anything
// not ticked from the very next request.

const CSRF = "vitest-csrf";
const RUN = Date.now().toString(36);
const NAME = `Packer ${RUN}`;
let personId = "";
const person = (method: "get" | "post" | "patch", url: string, body?: object) => {
  const r = request(app)[method](url).set("Cookie", [`access_token=${signAccessToken({ adminId: personId, role: "STAFF" })}`, `csrf_token=${CSRF}`]).set("X-CSRF-Token", CSRF);
  return body ? r.send(body) : r;
};

beforeAll(async () => {
  personId = (await prisma.adminUser.create({ data: { name: "Packer person", email: `packer-${RUN}@example.test`, passwordHash: "x", role: "STAFF", callPushSubscriptions: { create: { endpoint: `https://push.example.test/${RUN}`, p256dh: "x", auth: "x" } } } })).id;
});
afterAll(async () => {
  await prisma.adminInvite.deleteMany({ where: { email: { endsWith: `${RUN}@example.test` } } });
  await prisma.adminUser.deleteMany({ where: { email: { endsWith: `${RUN}@example.test` } } });
  await prisma.ownRole.deleteMany({ where: { name: { contains: RUN } } });
  await prisma.$disconnect();
});

describe("roles a store makes itself, over HTTP", () => {
  let roleId = "";

  it("only the owner makes one; its name is taken once; an owner's power is refused", async () => {
    const body = { name: NAME, basedOn: "STAFF", permissions: ["parcels.scan", "orders.manage"] };
    expect((await person("post", "/api/auth/own-roles", body)).status).toBe(403);
    const owner = await asOwner();
    expect((await owner.post("/api/auth/own-roles", { ...body, permissions: ["settings.manage"] })).status).toBe(400);
    const made = await owner.post("/api/auth/own-roles", body);
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    roleId = made.body.role.id;
    expect([...made.body.role.permissions].sort()).toEqual(["orders.manage", "orders.read", "parcels.scan"]);
    expect((await owner.post("/api/auth/own-roles", { ...body, name: NAME.toUpperCase() })).status).toBe(409);
  });

  it("giving it takes away the rest at once, and the console is told the same", async () => {
    const owner = await asOwner();
    expect((await person("get", "/api/customers/admin/stats")).status).toBe(200);
    const given = await owner.patch(`/api/auth/admins/${personId}`, { ownRoleId: roleId });
    expect(given.status, JSON.stringify(given.body)).toBe(200);
    expect(given.body.admin).toMatchObject({ role: "STAFF", ownRole: { id: roleId, name: NAME } });
    expect((await person("get", "/api/customers/admin/stats")).status).toBe(403);
    expect((await person("get", "/api/orders")).status).toBe(200);
    const me = (await person("get", "/api/auth/me")).body.admin;
    expect([...me.permissions].sort()).toEqual(["orders.manage", "orders.read", "parcels.scan"]);
    expect(me.ownRole.name).toBe(NAME);
    expect(await ringRecipients()).toContain(personId);
  });

  it("a change to the role reaches its people on their next request", async () => {
    const owner = await asOwner();
    expect((await owner.patch(`/api/auth/own-roles/${roleId}`, { name: NAME, permissions: ["parcels.scan"] })).status).toBe(200);
    expect((await person("get", "/api/orders")).status).toBe(403);
    // No orders, so no ringing either.
    expect(await ringRecipients()).not.toContain(personId);
    const log = await prisma.auditLog.findFirst({ where: { action: "own_roles.update", entityId: roleId }, orderBy: { createdAt: "desc" } });
    expect(log?.metadata).toMatchObject({ removed: ["orders.read", "orders.manage"], added: [] });
  });

  it("isn't removed while somebody has it or can still accept it", async () => {
    const owner = await asOwner();
    expect((await owner.delete(`/api/auth/own-roles/${roleId}`)).status).toBe(409);
    // A built-in role takes the own one off.
    const back = await owner.patch(`/api/auth/admins/${personId}`, { role: "MANAGER" });
    expect(back.body.admin).toMatchObject({ role: "MANAGER", ownRole: null });
    expect((await person("get", "/api/customers/admin/stats")).status).toBe(200);

    const email = `new-${RUN}@example.test`;
    expect((await owner.post("/api/auth/admin-invites", { name: "New", email, role: "STAFF", ownRoleId: roleId })).status).toBe(201);
    expect((await owner.delete(`/api/auth/own-roles/${roleId}`)).status).toBe(409);
    await prisma.adminInvite.updateMany({ where: { email }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await owner.delete(`/api/auth/own-roles/${roleId}`)).status).toBe(204);
    expect((await owner.delete(`/api/auth/own-roles/${roleId}`)).status).toBe(404);
  });

  it("an accepted invite starts with the role it was sent for", async () => {
    const owner = await asOwner();
    const role = (await owner.post("/api/auth/own-roles", { name: `Caller ${RUN}`, basedOn: "MANAGER", permissions: ["orders.read"] })).body.role;
    const invite = await owner.post("/api/auth/admin-invites", { name: "Caller", email: `caller-${RUN}@example.test`, role: "STAFF", ownRoleId: role.id });
    const accepted = await request(app).post("/api/auth/admin-invites/accept").send({ token: new URL(invite.body.acceptUrl).searchParams.get("token"), password: "a-long-password" });
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(201);
    expect(accepted.body.admin.permissions).toEqual(["orders.read"]);
    expect(await prisma.adminUser.findUniqueOrThrow({ where: { email: `caller-${RUN}@example.test` } })).toMatchObject({ role: "MANAGER", ownRoleId: role.id });
  });

  it("an owner can't be given one, and can't give themselves one", async () => {
    const owner = await asOwner();
    const role = (await owner.post("/api/auth/own-roles", { name: `Tiny ${RUN}`, basedOn: "STAFF", permissions: ["orders.read"] })).body.role;
    const me = (await owner.get("/api/auth/me")).body.admin;
    expect((await owner.patch(`/api/auth/admins/${me.id}`, { ownRoleId: role.id })).status).toBe(400);
    expect((await owner.patch(`/api/auth/admins/${personId}`, { role: "OWNER", ownRoleId: role.id })).status).toBe(400);
    expect((await owner.patch(`/api/auth/admins/${personId}`, { ownRoleId: "nope" })).status).toBe(400);
    await expect(prisma.adminUser.update({ where: { id: me.id }, data: { ownRoleId: role.id } })).rejects.toThrow();
  });
});
