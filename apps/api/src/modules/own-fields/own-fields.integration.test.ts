import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { OwnField, OwnFieldList } from "@clothing-brand/shared";
import request from "supertest";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { signAccessToken } from "../../lib/jwt";
import { getFinanceContext } from "../../domain/finance/finance-context";
import { asOwner, cleanupFixtures, createStockedProduct, placeOrder, purgeFinanceTables } from "../../test-fixtures";
import { toCustomerOrder } from "../orders/customer-order-view";
import { getOrderById, getOrderForCustomer } from "../orders/order.service";

// Settings › Your fields (docs/OWN_FIELDS.md): who may change the list, filling in, filtering, the export, the history.

const CSRF = "vitest-csrf";
const base = { choices: [], inList: false, newOrder: "no" as const, onPacking: false, onInvoice: false, hidden: false };
const NOTE: OwnField = { ...base, id: "fld_testnote", name: "Test gift note", type: "text", place: "orders", inList: true };
const WRAP: OwnField = { ...base, id: "fld_testwrap", name: "Test wrap", type: "choice", place: "orders", choices: [{ id: "opt_testred", label: "Red", hidden: false }, { id: "opt_testblue", label: "Blue", hidden: false }] };
const BIRTHDAY: OwnField = { ...base, id: "fld_testbirth", name: "Test birthday", type: "date", place: "customers", inList: true };
const clear = async () => {
  await prisma.ownField.deleteMany({ where: { id: { in: [NOTE.id, WRAP.id, BIRTHDAY.id] } } });
  await prisma.configRevision.deleteMany({ where: { scope: "own-fields" } });
};
let staffId = "";
beforeAll(async () => {
  await clear();
  staffId = (await prisma.adminUser.create({ data: { name: "Filler", email: `fields-${Date.now().toString(36)}@example.test`, passwordHash: "x", role: "STAFF" } })).id;
});
afterAll(async () => {
  await clear();
  await cleanupFixtures();
  await prisma.adminUser.deleteMany({ where: { id: staffId } });
  await prisma.$disconnect();
});
const auth = (r: request.Test) => r.set("Cookie", [`access_token=${signAccessToken({ adminId: staffId, role: "STAFF" })}`, `csrf_token=${CSRF}`]).set("X-CSRF-Token", CSRF);
const staff = { get: (u: string) => auth(request(app).get(u)), put: (u: string, b: object) => auth(request(app).put(u)).send(b) };
const ids = (res: request.Response) => (res.body.items as Array<{ id: string }>).map((i) => i.id);

describe("own fields over HTTP", () => {
  it("the owner makes the list; staff fill in, filter and empty", async () => {
    const empty = (await staff.get("/api/own-fields")).body as OwnFieldList;
    const fields = [...empty.fields, NOTE, WRAP, BIRTHDAY];
    expect((await staff.put("/api/own-fields", { fields, version: empty.version })).status).toBe(403);
    const owner = await asOwner();
    const saved = await owner.put("/api/own-fields", { fields, version: empty.version });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    // A page opened before that save doesn't overwrite it; the one just read does fit.
    expect((await owner.put("/api/own-fields", { fields: [], version: empty.version })).status).toBe(409);
    expect((await owner.put("/api/own-fields", { fields: saved.body.fields, version: saved.body.version })).status).toBe(200);

    const { variants } = await createStockedProduct({ stocks: [5] });
    const line = [{ variantId: variants[0]!.id, quantity: 1 }];
    const [a, b] = [await placeOrder(line), await placeOrder(line)];
    const put = (id: string, values: Record<string, string | null>) => staff.put(`/api/own-fields/orders/${id}`, { values });
    const filled = await put(a.id, { [NOTE.id]: " Happy 50% birthday ", [WRAP.id]: "opt_testred" });
    expect(filled.body.ownFields).toEqual([
      { id: NOTE.id, name: NOTE.name, value: "Happy 50% birthday", text: "Happy 50% birthday" },
      { id: WRAP.id, name: WRAP.name, value: "opt_testred", text: "Red" },
    ]);
    await put(b.id, { [WRAP.id]: "opt_testblue" });
    expect((await put(b.id, { [WRAP.id]: "opt_nosuch1" })).status).toBe(400);
    expect((await put(b.id, { [BIRTHDAY.id]: "2000-01-01" })).status).toBe(400);
    expect((await put("gone", { [NOTE.id]: "x" })).status).toBe(404);

    const find = async (filter: string) => ids(await staff.get(`/api/orders?ownField=${encodeURIComponent(filter)}`)).sort();
    expect(await find(WRAP.id)).toEqual([a.id, b.id].sort());
    expect(await find(`${WRAP.id}~opt_testblue`)).toEqual([b.id]);
    expect(await find(`${NOTE.id}~BIRTH`)).toEqual([a.id]);
    // Only what is set to show on the list comes with a row.
    expect((await staff.get(`/api/orders?ownField=${WRAP.id}~opt_testred`)).body.items[0].ownFields.map((f: { id: string }) => f.id)).toEqual([NOTE.id]);

    // The order page has them all; the plain order, which customer pages are built from, has none.
    expect((await staff.get(`/api/orders/${a.id}`)).body.order.ownFields).toHaveLength(2);
    expect(await getOrderById(a.id)).not.toHaveProperty("ownFields");
    const csv = (await owner.get(`/api/orders/export/csv?ownField=${NOTE.id}`)).text.split("\n");
    expect(csv[0]).toMatch(/,Test gift note,Test wrap$/);
    expect(csv[1]).toMatch(/,Happy 50% birthday,Red$/);

    expect((await put(a.id, { [NOTE.id]: "" })).body.ownFields).toHaveLength(1);
    expect(await find(NOTE.id)).toEqual([]);

    const customerId = (await prisma.order.findUniqueOrThrow({ where: { id: a.id } })).customerId!;
    expect((await staff.put(`/api/own-fields/customers/${customerId}`, { values: { [BIRTHDAY.id]: "1999-12-31" } })).body.ownFields[0].text).toBe("31 Dec 1999");
    const customers = await staff.get(`/api/customers/admin?ownField=${BIRTHDAY.id}~1999-12-31`);
    expect(ids(customers)).toEqual([customerId]);
    expect(customers.body.items[0].ownFields).toHaveLength(1);
    expect(ids(await staff.get(`/api/customers/admin?ownField=${BIRTHDAY.id}~1999-12-30`))).toEqual([]);
    expect((await staff.get(`/api/customers/admin/${customerId}`)).body.customer.ownFields).toHaveLength(1);
  });

  it("a field or choice switched off keeps what was filled in, can be emptied but not filled, and the change can be put back", async () => {
    const owner = await asOwner();
    const now = (await owner.get("/api/own-fields")).body as OwnFieldList;
    const off = await owner.put("/api/own-fields", {
      version: now.version,
      fields: now.fields.map((f) => (f.id === WRAP.id ? { ...f, hidden: true } : f)),
    });
    expect(off.status).toBe(200);
    const held = await prisma.orderOwnField.findFirstOrThrow({ where: { fieldId: WRAP.id, value: "opt_testred" } });
    const url = `/api/own-fields/orders/${held.orderId}`;
    expect((await staff.put(url, { values: { [WRAP.id]: "opt_testblue" } })).status).toBe(400);
    expect((await staff.get(`/api/orders/${held.orderId}`)).body.order.ownFields).toHaveLength(1);

    const history = await owner.get("/api/own-fields/history");
    const back = await owner.post(`/api/own-fields/history/${history.body.items[0].id}/restore`, {});
    expect((back.body as OwnFieldList).fields.find((f) => f.id === WRAP.id)).toMatchObject({ hidden: false });
    expect((await staff.put(url, { values: { [WRAP.id]: null } })).body.ownFields).toEqual([]);
  });

  it("New order needs a must field, saves what was typed, and the packing sheet prints only what it is set to", async () => {
    const owner = await asOwner();
    const now = (await owner.get("/api/own-fields")).body as OwnFieldList;
    const set: Record<string, Partial<OwnField>> = { [NOTE.id]: { newOrder: "ask" }, [WRAP.id]: { newOrder: "must", onPacking: true } };
    expect((await owner.put("/api/own-fields", { version: now.version, fields: now.fields.map((f) => ({ ...f, ...set[f.id] })) })).status).toBe(200);

    const { variants } = await createStockedProduct({ stocks: [5] });
    const order = {
      items: [{ variantId: variants[0]!.id, quantity: 1 }], customerName: "Own Fields", customerPhone: "01712345678", confirmNow: true,
      shippingDivision: "Dhaka", shippingDistrict: "Dhaka", shippingArea: "", shippingAddressLine: "House 1, Road 2", paymentMethod: "COD",
    };
    const count = () => prisma.order.count({ where: { items: { some: { variantId: variants[0]!.id } } } });
    const missing = await owner.post("/api/orders/admin", { ...order, ownFields: { [NOTE.id]: "For Rima" } });
    expect(missing.status).toBe(400);
    expect(JSON.stringify(missing.body)).toContain("Fill in Test wrap");
    expect(await count()).toBe(0);

    const made = await owner.post("/api/orders/admin", { ...order, ownFields: { [NOTE.id]: "For Rima", [WRAP.id]: "opt_testblue" } });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = made.body.order.id as string;
    expect((await owner.get(`/api/orders/${id}`)).body.order.ownFields.map((f: { text: string }) => f.text)).toEqual(["For Rima", "Blue"]);
    const pick = await owner.post("/api/warehouse/pick-list", { orderIds: [id] });
    expect(pick.body.sheets[0].ownFields.map((f: { name: string; text: string }) => `${f.name}: ${f.text}`)).toEqual(["Test wrap: Blue"]);
  });

  it("the invoice carries only the fields set to print there, for staff and for the customer alike", async () => {
    const owner = await asOwner();
    const { variants } = await createStockedProduct({ stocks: [5] });
    const order = await placeOrder([{ variantId: variants[0]!.id, quantity: 1 }]);
    await staff.put(`/api/own-fields/orders/${order.id}`, { values: { [NOTE.id]: "For Rima", [WRAP.id]: "opt_testblue" } });
    const customerId = (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).customerId!;
    const mine = async () => toCustomerOrder(await getOrderForCustomer(customerId, order.id)) as Record<string, unknown>;
    const onInvoice = async (patch: Partial<OwnField>) => {
      const now = (await owner.get("/api/own-fields")).body as OwnFieldList;
      expect((await owner.put("/api/own-fields", { version: now.version, fields: now.fields.map((f) => (f.id === WRAP.id ? { ...f, ...patch } : f)) })).status).toBe(200);
    };
    await onInvoice({ onInvoice: false, hidden: false });
    expect((await mine()).invoiceFields).toEqual([]);

    await onInvoice({ onInvoice: true });
    // Name and words only: the customer gets neither the other fields nor any field's id.
    const printed = [{ name: "Test wrap", text: "Blue" }];
    expect((await mine()).invoiceFields).toEqual(printed);
    expect(await mine()).not.toHaveProperty("ownFields");
    expect((await staff.get(`/api/orders/${order.id}`)).body.order.invoiceFields).toEqual(printed);

    await onInvoice({ hidden: true });
    expect((await mine()).invoiceFields).toEqual([]);
  });

  it("a supplier's and an employee's fields follow who may read and change the record itself", async () => {
    const owner = await asOwner();
    const SHOP: OwnField = { ...base, id: "fld_testshop", name: "Test shop name", type: "text", place: "suppliers" };
    const BLOOD: OwnField = { ...base, id: "fld_testblood", name: "Test blood group", type: "text", place: "employees" };
    await purgeFinanceTables();
    await getFinanceContext();
    const supplier = (await owner.post("/api/v1/purchasing/suppliers", { legalName: "Own Fields Supplier" })).body as { id: string };
    const employee = (await owner.post("/api/v1/finance/payroll/employees", { name: "Own Fields Employee", joinDate: "2026-06-01", basicSalary: 15000 })).body as { id: string };
    expect([supplier.id, employee.id], JSON.stringify([supplier, employee])).toEqual([expect.any(String), expect.any(String)]);
    try {
      const now = (await owner.get("/api/own-fields")).body as OwnFieldList;
      expect((await owner.put("/api/own-fields", { version: now.version, fields: [...now.fields, SHOP, BLOOD] })).status).toBe(200);

      const shop = `/api/own-fields/suppliers/${supplier.id}`;
      const blood = `/api/own-fields/employees/${employee.id}`;
      expect((await owner.put(shop, { values: { [SHOP.id]: "Rupali Fabrics" } })).body.ownFields).toEqual([{ id: SHOP.id, name: SHOP.name, value: "Rupali Fabrics", text: "Rupali Fabrics" }]);
      expect((await owner.put(blood, { values: { [BLOOD.id]: "B+" } })).body.ownFields).toHaveLength(1);
      expect((await owner.get(shop)).body.ownFields[0].text).toBe("Rupali Fabrics");
      expect((await owner.get(blood)).body.ownFields[0].text).toBe("B+");
      // A field belongs to one place, and a record has to be there.
      expect((await owner.put(shop, { values: { [BLOOD.id]: "B+" } })).status).toBe(400);
      expect((await owner.get("/api/own-fields/suppliers/gone")).status).toBe(404);
      // Staff buy from suppliers, so they see and fill in theirs. An employee opens only with payroll.
      expect((await staff.get(shop)).status).toBe(200);
      expect((await staff.put(shop, { values: { [SHOP.id]: "Rupali Traders" } })).status).toBe(200);
      expect((await staff.get(blood)).status).toBe(403);
      expect((await staff.put(blood, { values: { [BLOOD.id]: "O+" } })).status).toBe(403);
      expect((await owner.get(blood)).body.ownFields[0].text).toBe("B+");
      expect((await owner.put(shop, { values: { [SHOP.id]: "" } })).body.ownFields).toEqual([]);
    } finally {
      await prisma.ownField.deleteMany({ where: { id: { in: [SHOP.id, BLOOD.id] } } });
      await purgeFinanceTables();
    }
  });
});
