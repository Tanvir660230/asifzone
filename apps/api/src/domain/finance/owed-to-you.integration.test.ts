import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { PERMISSIONS, addDays } from "@clothing-brand/shared";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { signAccessToken } from "../../lib/jwt";
import { generateOrderNumber } from "../../lib/order-number";
import { cleanupFixtures, ownerId, purgeFinanceTables, RUN } from "../../test-fixtures";
import type { FinanceActor } from "./finance-audit";
import { businessToday, getFinanceContext } from "./finance-context";
import { ensureCommerceAccounting } from "./commerce-setup.service";
import { updateBusinessSettings } from "./chart.service";
import { postOpeningBalances } from "./opening-balances.service";
import { owedToYou } from "./owed-to-you.service";

// Money › Bills to pay › Owed to you: each customer who owes, from the books, adding up to Overview's "Customers still owe".

const CSRF = "vitest-csrf";
let admin = "";
let today = "";
const key: Record<string, string> = {};
const orderIds: string[] = [];

const api = () => {
  const cookie = [`access_token=${signAccessToken({ adminId: admin, role: "OWNER" })}`, `csrf_token=${CSRF}`];
  const auth = (r: request.Test) => r.set("Cookie", cookie).set("X-CSRF-Token", CSRF);
  return { get: (url: string) => auth(request(app).get(`/api/v1/finance${url}`)), post: (url: string, body: object = {}) => auth(request(app).post(`/api/v1/finance${url}`)).send(body) };
};
async function journal(entryDate: string, lines: Array<{ accountId: string; debit?: number; credit?: number; partyType?: string; partyId?: string }>) {
  const d = await api().post("/journals", { entryDate, description: `owed ${RUN}`, lines });
  expect(d.status, JSON.stringify(d.body)).toBe(201);
  const p = await api().post(`/journals/${d.body.journal.id}/post`);
  expect(p.status, JSON.stringify(p.body)).toBe(200);
}
async function makeOrder(name: string) {
  const o = await prisma.order.create({
    data: { orderNumber: generateOrderNumber(), paymentMethod: "COD", status: "DELIVERED", customerName: name, customerPhone: "01700000000", shippingDivision: "Dhaka", shippingDistrict: "Dhaka", shippingArea: "Uttara", shippingAddressLine: "House 1", subtotal: 1000, total: 1000 },
  });
  orderIds.push(o.id);
  return o;
}
const sale = (orderId: string, amount: number, days: number) =>
  journal(addDays(today, -days), [
    { accountId: key["asset.receivable_trade"]!, debit: amount, partyType: "Order", partyId: orderId },
    { accountId: key["revenue.merchandise"]!, credit: amount, partyType: "Order", partyId: orderId },
  ]);
const paid = (orderId: string, amount: number, days: number) =>
  journal(addDays(today, -days), [
    { accountId: key["clearing.manual_receipts"]!, debit: amount },
    { accountId: key["asset.receivable_trade"]!, credit: amount, partyType: "Order", partyId: orderId },
  ]);

beforeAll(async () => {
  await purgeFinanceTables();
  admin = await ownerId();
  const OWNER: FinanceActor = { type: "ADMIN", adminId: admin, label: "owner@test", permissions: [...PERMISSIONS] };
  await ensureCommerceAccounting(OWNER);
  const { business } = await getFinanceContext();
  today = businessToday(business);
  await updateBusinessSettings({ openingDate: addDays(today, -40), reason: "test" }, OWNER);
  await postOpeningBalances(OWNER, { nothingHeld: true });
  for (const m of (await api().get("/mappings")).body.mappings as Array<{ key: string; account: { id: string } | null }>) if (m.account) key[m.key] = m.account.id;
});

afterAll(async () => {
  await purgeFinanceTables();
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await cleanupFixtures();
});

describe("who owes you", () => {
  it("lists each order still owed, oldest first, part payments taken off, and ties to the Overview", async () => {
    const [partly, old, settled, over] = [await makeOrder("Partly"), await makeOrder("Old"), await makeOrder("Settled"), await makeOrder("Over")];
    await sale(partly.id, 1000, 3);
    await paid(partly.id, 400, 1);
    await sale(old.id, 250, 20);
    await sale(settled.id, 700, 5);
    await paid(settled.id, 700, 4);
    await sale(over.id, 500, 6);
    await paid(over.id, 620, 2);
    const ahead = await makeOrder("Ahead");
    await prisma.order.update({ where: { id: ahead.id }, data: { status: "CONFIRMED" } });
    await paid(ahead.id, 300, 1);
    await journal(addDays(today, -8), [{ accountId: key["asset.receivable_trade"]!, debit: 90 }, { accountId: key["revenue.merchandise"]!, credit: 90 }]);
    await prisma.order.update({ where: { id: partly.id }, data: { doorShortfallAt: new Date() } });

    const res = await api().get("/owed-to-you");
    expect(res.status).toBe(200);
    const b = res.body;
    expect(b.customers.map((c: { customerName: string; amount: number; days: number; needsDecision: boolean }) => [c.customerName, c.amount, c.days, c.needsDecision])).toEqual([
      ["Old", 250, 20, false],
      ["Partly", 600, 3, true],
    ]);
    expect(b.toCustomers).toMatchObject([{ customerName: "Over", amount: 120 }]);
    // Paid before delivery is an advance, not money to give back.
    expect(b.paidAhead).toMatchObject([{ customerName: "Ahead", amount: 300 }]);
    expect(b.withoutOrder).toBe(90);

    const home = (await api().get("/owner-home")).body.money.owedToUs;
    const listed = b.customers.reduce((s: number, c: { amount: number }) => s + c.amount, 0) - [...b.toCustomers, ...b.paidAhead].reduce((s: number, c: { amount: number }) => s + c.amount, 0);
    expect(listed + b.withoutOrder + b.notBanked).toBe(home.customers);
    expect([b.courier, b.gateways]).toEqual([home.courier, home.gateways]);
  });

  it("keeps names and phones from somebody who may not read orders", async () => {
    const r = await owedToYou({ sensitive: false, orders: false });
    expect(r.customers.length).toBeGreaterThan(0);
    expect(r.customers.every((c) => c.customerName === null && c.customerPhone === null && c.orderNumber !== null)).toBe(true);
  });
});
