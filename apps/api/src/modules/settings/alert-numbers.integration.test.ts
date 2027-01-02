import { afterAll, describe, expect, it } from "vitest";
import { ALERT_NUMBERS, ALERT_NUMBER_KEYS, readAlertNumbers } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { asOwner, cleanupFixtures, createStockedProduct, placeOrder } from "../../test-fixtures";
import { reorderDue } from "../../domain/stock/stock-today.service";

// docs/ALERT_NUMBERS.md: when the store warns staff is a setting; the default is what was fixed in code before.

const defaults = Object.fromEntries(ALERT_NUMBER_KEYS.map((k) => [k, ALERT_NUMBERS[k].fallback]));

afterAll(async () => {
  await (await asOwner()).patch("/api/settings", defaults);
  await cleanupFixtures();
});

const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000);

describe("alert numbers", () => {
  it("start at the built-in numbers, also for settings saved before they existed", async () => {
    expect(readAlertNumbers({})).toEqual(defaults);
    const res = await (await asOwner()).get("/api/settings").expect(200);
    expect(readAlertNumbers(res.body.settings)).toEqual(defaults);
  });

  it("refuse a number outside the range", async () => {
    await (await asOwner()).patch("/api/settings", { codPendingHours: 2 }).expect(400);
    await (await asOwner()).patch("/api/settings", { reorderWithinDays: 31 }).expect(400);
  });

  it("move the duplicate window and say the store's own hours", async () => {
    const owner = await asOwner();
    const { variants } = await createStockedProduct({ stocks: [20] });
    const customerPhone = `0181${String(Date.now()).slice(-7)}`;
    const item = [{ variantId: variants[0]!.id, quantity: 1 }];
    const old = await placeOrder(item, { customerPhone } as never);
    const recent = await placeOrder(item, { customerPhone } as never);
    await prisma.order.update({ where: { id: old.id }, data: { createdAt: ago(96) } });
    const duplicateOf = async () => (await owner.get(`/api/orders/${recent.id}`)).body.order.possibleDuplicateOf;
    expect(await duplicateOf()).toBeNull();
    await owner.patch("/api/settings", { duplicateOrderHours: 120 }).expect(200);
    expect(await duplicateOf()).toEqual({ id: old.id, orderNumber: old.orderNumber, withinHours: 120 });
  });

  it("move when a cash on delivery order counts as waiting too long", async () => {
    const owner = await asOwner();
    const { variants } = await createStockedProduct({ stocks: [20] });
    const order = await placeOrder([{ variantId: variants[0]!.id, quantity: 1 }], { customerPhone: `0191${String(Date.now()).slice(-7)}`, paymentMethod: "COD" } as never);
    await prisma.order.update({ where: { id: order.id }, data: { createdAt: ago(20) } });
    const waiting = async () => (await owner.get(`/api/orders?codPendingStale=true&pageSize=100&search=${order.orderNumber}`)).body.items.map((o: { id: string }) => o.id);
    expect(await waiting()).toEqual([]);
    await owner.patch("/api/settings", { codPendingHours: 12 }).expect(200);
    expect(await waiting()).toEqual([order.id]);
  });

  it("move how early a reorder shows", () => {
    const item = (orderBy: string) => ({ variantId: orderBy, status: "OK", reorder: { suggested: 5, orderBy } });
    const items = [item("2026-10-26"), item("2026-10-30")] as never[];
    const ids = (within?: number) => reorderDue(items, "2026-10-24", within).map((i: { variantId: string }) => i.variantId);
    expect(ids()).toEqual(["2026-10-26"]);
    expect(ids(7)).toEqual(["2026-10-26", "2026-10-30"]);
    expect(ids(0)).toEqual([]);
  });
});
