import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { OwnTag, OwnTagList } from "@clothing-brand/shared";
import request from "supertest";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { signAccessToken } from "../../lib/jwt";
import { asOwner, cleanupFixtures, createStockedProduct, placeOrder } from "../../test-fixtures";
import { getOrderById } from "../orders/order.service";

// Settings › Tags (docs/OWN_TAGS.md): who may change the list, tagging in bulk, filtering, and the change history.

const CSRF = "vitest-csrf";
const GIFT: OwnTag = { id: "own_testgift", name: "Test gift", colour: "green", usedOn: "orders", hidden: false };
const VIP: OwnTag = { id: "own_testvip1", name: "Test VIP", colour: "amber", usedOn: "both", hidden: false };
const clear = async () => {
  await prisma.ownTag.deleteMany({ where: { id: { in: [GIFT.id, VIP.id] } } });
  await prisma.configRevision.deleteMany({ where: { scope: "own-tags" } });
};
let staffId = "";
beforeAll(async () => {
  await clear();
  staffId = (await prisma.adminUser.create({ data: { name: "Tagger", email: `tags-${Date.now().toString(36)}@example.test`, passwordHash: "x", role: "STAFF" } })).id;
});
afterAll(async () => {
  await clear();
  await cleanupFixtures();
  await prisma.adminUser.deleteMany({ where: { id: staffId } });
  await prisma.$disconnect();
});

const auth = (r: request.Test) => r.set("Cookie", [`access_token=${signAccessToken({ adminId: staffId, role: "STAFF" })}`, `csrf_token=${CSRF}`]).set("X-CSRF-Token", CSRF);
const staff = {
  get: (u: string) => auth(request(app).get(u)),
  put: (u: string, b: object) => auth(request(app).put(u)).send(b),
  post: (u: string, b: object) => auth(request(app).post(u)).send(b),
};
const ids = (res: request.Response) => (res.body.items as Array<{ id: string }>).map((i) => i.id);

describe("own tags over HTTP", () => {
  it("the owner makes the list; staff tag, filter and untag orders and customers", async () => {
    const empty = (await staff.get("/api/own-tags")).body as OwnTagList;
    expect((await staff.put("/api/own-tags", { tags: [GIFT], version: empty.version })).status).toBe(403);
    const owner = await asOwner();
    const saved = await owner.put("/api/own-tags", { tags: [...empty.tags, GIFT, VIP], version: empty.version });
    expect(saved.status).toBe(200);
    // A page opened before that save doesn't overwrite it.
    expect((await owner.put("/api/own-tags", { tags: [], version: empty.version })).status).toBe(409);

    const { variants } = await createStockedProduct({ stocks: [5] });
    const line = [{ variantId: variants[0]!.id, quantity: 1 }];
    const [a, b] = [await placeOrder(line), await placeOrder(line)];
    const tagged = await staff.post("/api/own-tags/orders", { ids: [a.id, b.id, "gone"], add: [GIFT.id] });
    expect(tagged.body).toEqual({ changed: 2 });
    // Tagging again changes nothing.
    expect((await staff.post("/api/own-tags/orders", { ids: [a.id], add: [GIFT.id] })).body).toEqual({ changed: 0 });
    await staff.post("/api/own-tags/orders", { ids: [b.id], add: [VIP.id], remove: [GIFT.id] });

    const list = await staff.get(`/api/orders?ownTag=${GIFT.id}`);
    expect(ids(list)).toEqual([a.id]);
    expect(list.body.items[0].ownTags).toEqual([{ id: GIFT.id, name: GIFT.name, colour: "green" }]);

    const customerId = (await prisma.order.findUniqueOrThrow({ where: { id: a.id } })).customerId!;
    // "Gift" is for orders only.
    expect((await staff.post("/api/own-tags/customers", { ids: [customerId], add: [GIFT.id] })).status).toBe(400);
    expect((await staff.post("/api/own-tags/customers", { ids: [customerId], add: [VIP.id] })).body).toEqual({ changed: 1 });
    const customers = await staff.get(`/api/customers/admin?ownTag=${VIP.id}`);
    expect(ids(customers)).toEqual([customerId]);
    expect(customers.body.items[0].ownTags).toEqual([{ id: VIP.id, name: VIP.name, colour: "amber" }]);
    expect((await staff.get(`/api/customers/admin/${customerId}`)).body.customer.ownTags).toHaveLength(1);

    // The order page shows both; the plain order, which customer pages are built from, carries neither.
    const page = (await staff.get(`/api/orders/${a.id}`)).body.order;
    expect([page.ownTags.length, page.customerOwnTags.length]).toEqual([1, 1]);
    expect(await getOrderById(a.id)).not.toHaveProperty("ownTags");
  });

  it("a tag switched off stays where it is but is no longer offered, and the change can be put back", async () => {
    const owner = await asOwner();
    const now = (await owner.get("/api/own-tags")).body as OwnTagList;
    const off = await owner.put("/api/own-tags", { tags: now.tags.map((t) => (t.id === GIFT.id ? { ...t, hidden: true } : t)), version: now.version });
    expect(off.status).toBe(200);
    const order = await prisma.orderOwnTag.findFirstOrThrow({ where: { tagId: GIFT.id } });
    expect(ids(await owner.get(`/api/orders?ownTag=${GIFT.id}`))).toEqual([order.orderId]);
    expect((await owner.post("/api/own-tags/orders", { ids: [order.orderId], add: [GIFT.id] })).status).toBe(400);

    const history = await owner.get("/api/own-tags/history");
    expect(history.body.items).toHaveLength(2);
    const back = await owner.post(`/api/own-tags/history/${history.body.items[0].id}/restore`, {});
    expect((back.body as OwnTagList).tags.find((t) => t.id === GIFT.id)).toMatchObject({ hidden: false });
  });
});
