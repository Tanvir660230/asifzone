import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../config/prisma";
import { asOwner, cleanupFixtures, createStockedProduct, placeOrder } from "../../test-fixtures";

// Finding someone to call (2026-12-26): a phone matches however it is typed, in every admin search that covers customers,
// and the call screens say what was ordered.

const tail = String(Date.now()).slice(-8);
const PHONE = `017${tail}`;
const ALT = `016${tail}`;
const NAME = `হৃদয় ${tail}`; // য় as one letter
let order: { id: string; orderNumber: string };

const bangla = (s: string) => s.replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]!);
const WAYS: Array<[string, string]> = [
  ["as stored", PHONE],
  ["with a hyphen", `${PHONE.slice(0, 5)}-${PHONE.slice(5)}`],
  ["with +88 and a hyphen", `+88${PHONE.slice(0, 5)}-${PHONE.slice(5)}`],
  ["with +88 and spaces", `+88 ${PHONE.slice(0, 5)} ${PHONE.slice(5)}`],
  ["with 88 and no plus", `88${PHONE}`],
  ["in Bangla digits", bangla(PHONE)],
  ["in Bangla digits with a hyphen", bangla(`+88${PHONE.slice(0, 5)}-${PHONE.slice(5)}`)],
  ["without the first 0", PHONE.slice(1)],
];

beforeAll(async () => {
  const { variants } = await createStockedProduct({ stocks: [10] });
  order = await placeOrder([{ variantId: variants[0]!.id, quantity: 2 }], { customerPhone: PHONE, customerName: NAME, altPhone: ALT });
});

afterAll(async () => {
  await prisma.phoneCall.deleteMany({ where: { phone: { in: [PHONE, ALT] } } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

describe("searching by phone", () => {
  it.each(WAYS)("finds the order %s", async (_, typed) => {
    const api = await asOwner();
    const [orders, find] = await Promise.all([
      api.get(`/api/orders?search=${encodeURIComponent(typed)}`),
      api.get(`/api/phone-calls/find?q=${encodeURIComponent(typed)}`),
    ]);
    expect(orders.body.items.map((o: { id: string }) => o.id)).toEqual([order.id]);
    expect(find.body.items).toMatchObject([{ phone: PHONE, orderId: order.id, customerName: NAME }]);
  });

  it("finds the order by its other number, and offers that number to ring", async () => {
    const api = await asOwner();
    expect((await api.get(`/api/orders?search=${encodeURIComponent(`+88${ALT}`)}`)).body.items).toHaveLength(1);
    expect((await api.get(`/api/phone-calls/find?q=${ALT}`)).body.items[0].phone).toBe(ALT);
  });

  it("finds the customer on the Customers page, and nobody for a name that only looks close", async () => {
    const api = await asOwner();
    const c = await prisma.customer.create({ data: { name: `Find ${tail}`, phone: PHONE } });
    try {
      for (const [, typed] of WAYS) {
        const res = await api.get(`/api/customers/admin?search=${encodeURIComponent(typed)}`);
        expect(res.body.items.map((i: { id: string }) => i.id), typed).toContain(c.id);
      }
      expect((await api.get(`/api/customers/admin?search=${encodeURIComponent(`Nobody ${tail}`)}`)).body.items).toEqual([]);
    } finally {
      await prisma.customer.delete({ where: { id: c.id } });
    }
  });
});

describe("searching by name", () => {
  it("finds a Bangla name typed with either form of য়", async () => {
    const api = await asOwner();
    for (const typed of [NAME, NAME.normalize("NFC"), bangla(NAME)]) {
      const res = await api.get(`/api/orders?search=${encodeURIComponent(typed)}`);
      // Bangla digits in a name are folded too, so all three are the same search.
      expect(res.body.items.map((o: { id: string }) => o.id), typed).toEqual([order.id]);
    }
  });
});

describe("what was ordered, on the call screens", () => {
  it("is on the found person, the caller card and the call log", async () => {
    const api = await asOwner();
    const started = await api.post("/api/phone-calls", { direction: "OUT", phone: PHONE, orderId: order.id });
    await api.patch(`/api/phone-calls/${started.body.id}`, { result: "NO_ANSWER" });
    const loose = await api.post("/api/phone-calls", { direction: "OUT", phone: PHONE });
    await api.patch(`/api/phone-calls/${loose.body.id}`, { result: "BUSY" });

    const [found, card, log] = await Promise.all([
      api.get(`/api/phone-calls/find?q=${order.orderNumber}`),
      api.get(`/api/phone-calls/lookup?phone=${PHONE}`),
      api.get(`/api/phone-calls/log?q=${encodeURIComponent(bangla(PHONE))}`),
    ]);
    const line = found.body.items[0].items[0] as string;
    expect(line).toMatch(/× 2$/);
    expect(found.body.items[0].lastCall).toMatchObject({ direction: "OUT", result: "BUSY" });
    expect(card.body.openOrders[0].items).toEqual([line]);
    expect(log.body.items.map((c: { items: string[] }) => c.items)).toEqual([[line], [line]]);
  });
});

describe("calling again straight after an unanswered call", () => {
  it("is the same try: it never uses up another of the order's calls", async () => {
    const api = await asOwner();
    const record = (redial?: boolean) => api.post(`/api/orders/${order.id}/confirmation-attempts`, { outcome: "NO_ANSWER", note: "Browser call", redial });
    expect((await record()).body.unreached).toBe(1);
    expect((await record(true)).body.unreached).toBe(1);
    const third = await record(true);
    expect(third.body.unreached).toBe(1);
    expect(third.body.attempts).toHaveLength(3);
    // A call made on its own counts.
    expect((await record()).body.unreached).toBe(2);
    // Tapped by hand right after the browser wrote it down: the same call.
    const tapped = await api.post(`/api/orders/${order.id}/confirmation-attempts`, { outcome: "SWITCHED_OFF" });
    expect(tapped.body.unreached).toBe(2);
  });

  it("long after the last call, it is a new try", async () => {
    const { variants } = await createStockedProduct({ stocks: [5] });
    const other = await placeOrder([{ variantId: variants[0]!.id, quantity: 1 }], { customerPhone: PHONE, customerName: NAME });
    await prisma.orderConfirmationAttempt.create({ data: { orderId: other.id, outcome: "NO_ANSWER", createdAt: new Date(Date.now() - 60 * 60_000) } });
    await prisma.order.update({ where: { id: other.id }, data: { confirmationUnreached: 1 } });
    const res = await (await asOwner()).post(`/api/orders/${other.id}/confirmation-attempts`, { outcome: "NO_ANSWER", redial: true });
    expect(res.body.unreached).toBe(2);
  });
});
