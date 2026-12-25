import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { formatMoney, parcelCheckMessage } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { asOwner, cleanupFixtures, createStockedProduct, ownerId, placeOrder } from "../../test-fixtures";
import { parcelsToCheck, recordParcelCheck } from "./parcel-checks.service";

// Calls > Parcels: parcels out for days without a result, to call the customer before they come back.
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);
const ids: Record<string, string> = {};
let adminId = "";

async function parcel(name: string, data: Record<string, unknown>) {
  const { variants } = await createStockedProduct({ stocks: [5], basePrice: 500 });
  const { id } = await placeOrder([{ variantId: variants[0]!.id, quantity: 1 }]);
  await prisma.order.update({ where: { id }, data: { status: "SHIPPED", courierConsignmentId: `c-${id}`, courierStatus: "pending", ...data } });
  ids[name] = id;
}
const listed = async (now?: Date) => {
  const mine = new Map(Object.entries(ids).map(([k, v]) => [v, k]));
  return (await parcelsToCheck(now)).items.filter((i) => mine.has(i.orderId)).map((i) => mine.get(i.orderId));
};

beforeAll(async () => {
  adminId = await ownerId();
  await parcel("four", { courierBookedAt: ago(4.2) });
  await parcel("six", { courierBookedAt: ago(6.2), handedOverAt: ago(5.9), courierStatus: "hold" });
  await parcel("fresh", { courierBookedAt: ago(1) });
  await parcel("handedLate", { courierBookedAt: ago(5), handedOverAt: ago(2) });
  await parcel("reported", { courierBookedAt: ago(5), courierStatus: "delivered_approval_pending" });
  await parcel("neverSynced", { courierBookedAt: ago(3.5), courierStatus: null });
  await parcel("delivered", { courierBookedAt: ago(5), status: "DELIVERED" });
});
afterAll(async () => {
  await cleanupFixtures();
});

describe("parcels to check", () => {
  it("lists shipped parcels without a result past the store's days, longest out first", async () => {
    expect(await listed()).toEqual(["six", "four", "neverSynced"]);
    const six = (await parcelsToCheck()).items.find((i) => i.orderId === ids.six)!;
    expect(six).toMatchObject({ daysOut: 5, onHold: true, last: null });
    expect(six.toCollect).toBeGreaterThan(0);
    expect(six.items).toHaveLength(1);
  });

  it("an answer takes it off until it is time to ask again, and changes nothing else on the order", async () => {
    const before = await prisma.order.findUniqueOrThrow({ where: { id: ids.four! } });
    const owner = await asOwner();
    const res = await owner.post(`/api/phone-calls/parcels/${ids.four}`, { result: "NO_ANSWER" });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await listed()).toEqual(["six", "neverSynced"]);
    expect(await listed(new Date(Date.now() + 4.1 * 3_600_000))).toEqual(["six", "four", "neverSynced"]);
    const after = await prisma.order.findUniqueOrThrow({ where: { id: ids.four! }, include: { statusHistory: true } });
    expect(after).toMatchObject({ status: before.status, total: before.total, paymentStatus: before.paymentStatus, courierStatus: before.courierStatus });
    expect(after.statusHistory.some((h) => h.note?.includes("no answer"))).toBe(true);
  });

  it("someone who doesn't want it isn't asked again", async () => {
    await recordParcelCheck(ids.six!, "WONT_TAKE", adminId);
    expect(await listed(new Date(Date.now() + 10 * DAY))).not.toContain("six");
  });

  it("refuses an answer for a parcel no longer with the courier, and an unknown answer", async () => {
    await expect(recordParcelCheck(ids.delivered!, "WILL_TAKE", adminId)).rejects.toMatchObject({ statusCode: 409 });
    const owner = await asOwner();
    expect((await owner.post(`/api/phone-calls/parcels/${ids.four}`, { result: "MAYBE" })).status).toBe(400);
  });

  it("the count on the Calls page is the list's length", async () => {
    const owner = await asOwner();
    const [live, list] = await Promise.all([owner.get("/api/phone-calls/live"), owner.get("/api/phone-calls/parcels")]);
    expect(live.body.parcelsToCheck).toBe(list.body.items.length);
  });
});

describe("the WhatsApp message", () => {
  it("names the store, the item and the amount; no amount on a prepaid parcel", () => {
    const p = { customerName: "রহিম", items: [{ name: "Boxy Tee", size: "L", color: "Black", quantity: 1 }], toCollect: 1690, trackingLink: "https://example.test/t" };
    const text = parcelCheckMessage(p, "Test Shop", formatMoney(p.toCollect, "BDT"));
    for (const part of ["রহিম", "Test Shop", "Boxy Tee", "৳1,690", "https://example.test/t"]) expect(text).toContain(part);
    expect(parcelCheckMessage({ ...p, toCollect: 0, trackingLink: null }, "Test Shop", formatMoney(0, "BDT"))).not.toMatch(/৳|http/);
  });
});
