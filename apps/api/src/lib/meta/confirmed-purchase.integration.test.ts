import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { prisma } from "../../config/prisma";
import { overrideIntegrationsForTests } from "../../config/integration-overrides";
import { createOrder, updateOrderStatus } from "../../modules/orders/order.service";
import { getProviders } from "../../providers/registry";
import { checkout, cleanupFixtures, createStockedProduct, ownerId } from "../../test-fixtures";
import { processMessagingPurchase } from "./messaging-purchase";
import { getAdSignals } from "../../modules/settings/ad-signals.service";

const RUN = Date.now().toString(36);
let variantId: string;
let restoreIntegrations: () => void;
let admin: string;
const orderIds: string[] = [];
const conversationIds: string[] = [];

beforeAll(async () => {
  const { variants } = await createStockedProduct({ stocks: [50], basePrice: 1500 });
  variantId = variants[0]!.id;
  admin = await ownerId();
  restoreIntegrations = overrideIntegrationsForTests({ META_PAGE_ID: "PAGE1", META_PAGE_ACCESS_TOKEN: "page-token", WHATSAPP_WABA_ID: "WABA1", WHATSAPP_ACCESS_TOKEN: "wa-token" });
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  restoreIntegrations();
  await prisma.adSignal.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.outboxEvent.deleteMany({ where: { aggregateId: { in: orderIds } } });
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await prisma.conversation.deleteMany({ where: { id: { in: conversationIds } } });
  await cleanupFixtures();
});

const intentsFor = (orderId: string, consumer: string) => prisma.outboxEvent.findMany({ where: { aggregateId: orderId, consumer } });

async function order(phone: string, metaContext?: { fbp: string }) {
  const o = await createOrder(checkout([{ variantId, quantity: 1 }], { customerPhone: phone }), null, metaContext ? { metaContext } : {});
  orderIds.push(o.id);
  return o;
}

async function chat(data: { channel: "WHATSAPP" | "MESSENGER"; phone?: string; ctwaClid?: string; adReferredAt?: Date }) {
  const c = await prisma.conversation.create({
    data: {
      channel: data.channel,
      externalThreadId: `${data.channel}-${RUN}-${conversationIds.length}`,
      subject: "chat",
      contactName: "Rahim",
      phone: data.phone ?? null,
      ctwaClid: data.ctwaClid ?? null,
      adId: data.adReferredAt ? "120210000000001" : null,
      adReferredAt: data.adReferredAt ?? null,
    },
  });
  conversationIds.push(c.id);
  return c;
}

describe("Purchase on confirm", () => {
  it("a website order sends no Purchase when placed, one when confirmed, never twice", async () => {
    vi.spyOn(getProviders().serverEvents, "enabled").mockReturnValue(true);
    const o = await order("01711000001", { fbp: "fb.1.1733300000000.1" });
    expect(await intentsFor(o.id, "meta-capi-purchase")).toHaveLength(0);

    await updateOrderStatus(o.id, { status: "CONFIRMED" }, admin);
    const [intent, ...more] = await intentsFor(o.id, "meta-capi-purchase");
    expect(more).toHaveLength(0);
    expect(intent).toMatchObject({ eventType: "order.status_changed.v1", eventKey: `order:${o.id}` });
    expect((intent!.payload as { confirmedAt?: string }).confirmedAt).toBeTruthy();
    expect(await intentsFor(o.id, "meta-messaging-purchase")).toHaveLength(0);
  });

  it("with the setting on 'placed', a website order sends its Purchase at once and not again at the confirm", async () => {
    vi.spyOn(getProviders().serverEvents, "enabled").mockReturnValue(true);
    const restore = overrideIntegrationsForTests({ AD_PURCHASE_TIMING: "placed" });
    try {
      const o = await order("01711000009", { fbp: "fb.1.1733300000000.9" });
      const [intent, ...more] = await intentsFor(o.id, "meta-capi-purchase");
      expect(more).toHaveLength(0);
      expect(intent).toMatchObject({ eventKey: `order:${o.id}` });

      await updateOrderStatus(o.id, { status: "CONFIRMED" }, admin);
      expect(await intentsFor(o.id, "meta-capi-purchase")).toHaveLength(1);
    } finally {
      restore();
    }
  });

  it("the settings page counts what each choice would have reported", async () => {
    const before = await getAdSignals();
    const confirmed = await order("01711000011", { fbp: "fb.1.1733300000000.11" });
    const dropped = await order("01711000012", { fbp: "fb.1.1733300000000.12" });
    await order("01711000013", { fbp: "fb.1.1733300000000.13" });
    await order("01711000014"); // typed in by the team: no ad click behind it, so it is not counted
    await updateOrderStatus(confirmed.id, { status: "CONFIRMED" }, admin);
    await updateOrderStatus(dropped.id, { status: "CANCELLED", note: "Customer said no" }, admin);

    const after = await getAdSignals();
    expect(after.timing).toBe("confirmed");
    expect(after.week.placed - before.week.placed).toBe(3);
    expect(after.week.confirmed - before.week.confirmed).toBe(1);
    expect(after.week.cancelled - before.week.cancelled).toBe(1);
    expect(after.week.waiting - before.week.waiting).toBe(1);
    expect(after.week.typicalWaitMinutes).not.toBeNull();
  });

  it("a cancelled order never becomes a Purchase", async () => {
    vi.spyOn(getProviders().serverEvents, "enabled").mockReturnValue(true);
    const o = await order("01711000002", { fbp: "fb.1.1733300000000.2" });
    await updateOrderStatus(o.id, { status: "CANCELLED", note: "Customer said no" }, admin);
    expect(await intentsFor(o.id, "meta-capi-purchase")).toHaveLength(0);
  });

  it("a chat order is reported through Business Messaging once, with the ad's click id", async () => {
    vi.spyOn(getProviders().messagingEvents, "enabled").mockReturnValue(true);
    const send = vi.spyOn(getProviders().messagingEvents, "send").mockResolvedValue({ eventsReceived: 1 });
    const c = await chat({ channel: "WHATSAPP", phone: "01811000003", ctwaClid: "ARAkClick", adReferredAt: new Date() });
    const o = await order("01811000003");
    await prisma.order.update({ where: { id: o.id }, data: { conversationId: c.id } });

    await updateOrderStatus(o.id, { status: "CONFIRMED" }, admin);
    expect(await intentsFor(o.id, "meta-messaging-purchase")).toHaveLength(1);

    const confirmedAt = new Date();
    expect(await processMessagingPurchase({ orderId: o.id, confirmedAt })).toBe("sent");
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ messaging_channel: "whatsapp", user_data: expect.objectContaining({ ctwa_clid: "ARAkClick" }) }));
    // Meta does not de-duplicate: the ledger does.
    expect(await processMessagingPurchase({ orderId: o.id, confirmedAt })).toBe("skipped");
    expect(send).toHaveBeenCalledTimes(1);
    expect(await prisma.adSignal.findUnique({ where: { orderId_platform_kind: { orderId: o.id, platform: "META", kind: "PURCHASE" } } })).toMatchObject({ status: "SENT" });
  });

  it("an order typed in by staff matches a chat an ad opened with the same number; an old or ad-less chat does not", async () => {
    vi.spyOn(getProviders().messagingEvents, "enabled").mockReturnValue(true);
    const send = vi.spyOn(getProviders().messagingEvents, "send").mockResolvedValue({ eventsReceived: 1 });
    await chat({ channel: "WHATSAPP", phone: "01911000004", adReferredAt: new Date() });
    const matched = await order("+8801911000004");
    expect(await processMessagingPurchase({ orderId: matched.id, confirmedAt: new Date() })).toBe("sent");
    expect(send.mock.calls[0]![0].user_data).toHaveProperty("ph");

    await chat({ channel: "WHATSAPP", phone: "01911000005" });
    await chat({ channel: "WHATSAPP", phone: "01911000006", adReferredAt: new Date(Date.now() - 40 * 24 * 3600 * 1000) });
    for (const phone of ["01911000005", "01911000006"]) {
      const o = await order(phone);
      expect(await processMessagingPurchase({ orderId: o.id, confirmedAt: new Date() })).toBe("skipped");
    }
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("a Meta failure is written to the ledger and retried", async () => {
    vi.spyOn(getProviders().messagingEvents, "enabled").mockReturnValue(true);
    vi.spyOn(getProviders().messagingEvents, "send").mockRejectedValue(new Error("network down"));
    const c = await chat({ channel: "MESSENGER", adReferredAt: new Date() });
    const o = await order("01611000007");
    await prisma.order.update({ where: { id: o.id }, data: { conversationId: c.id } });
    await expect(processMessagingPurchase({ orderId: o.id, confirmedAt: new Date() })).rejects.toThrow("network down");
    expect(await prisma.adSignal.findUnique({ where: { orderId_platform_kind: { orderId: o.id, platform: "META", kind: "PURCHASE" } } })).toMatchObject({ status: "FAILED" });
  });
});
