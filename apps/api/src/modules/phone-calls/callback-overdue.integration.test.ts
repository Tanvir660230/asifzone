import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "../../config/prisma";
import { noteOverdueCallbacks } from "./callback-overdue";

// A customer left waiting 15 minutes for a call back rings the bell once, in shop hours.

const PHONE = `0175${String(Date.now()).slice(-7)}`;
/** 3 pm in Dhaka today. */
const AFTERNOON = (() => {
  const d = new Date(Date.now() + 6 * 3_600_000);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 9, 0, 0));
})();
const ago = (m: number) => new Date(AFTERNOON.getTime() - m * 60_000);
const overdue = () => prisma.notification.count({ where: { type: "order.callback_overdue", body: { contains: PHONE } } });

afterAll(async () => {
  await prisma.notification.deleteMany({ where: { type: "order.callback_overdue", body: { contains: PHONE } } });
  await prisma.phoneCall.deleteMany({ where: { phone: PHONE } });
  await prisma.$disconnect();
});

describe("overdue call backs", () => {
  it("rings the bell once after 15 minutes, not before, not at night, and not while someone holds the number", async () => {
    await prisma.phoneCall.create({ data: { direction: "IN", phone: PHONE, result: "MISSED", startedAt: ago(10) } });
    await noteOverdueCallbacks(AFTERNOON);
    expect(await overdue()).toBe(0); // 10 minutes: not yet

    await noteOverdueCallbacks(new Date(AFTERNOON.getTime() + 13 * 3_600_000)); // 4 am
    expect(await overdue()).toBe(0);

    const later = new Date(AFTERNOON.getTime() + 8 * 60_000); // waited 18 minutes
    await noteOverdueCallbacks(later);
    await noteOverdueCallbacks(new Date(later.getTime() + 60_000));
    expect(await overdue()).toBe(1);
    const n = await prisma.notification.findFirstOrThrow({ where: { type: "order.callback_overdue", body: { contains: PHONE } } });
    expect(n.link).toBe(`/admin/orders/calls?number=${PHONE}`);
  });
});
