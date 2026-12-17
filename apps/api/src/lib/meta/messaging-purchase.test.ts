import { describe, it, expect } from "vitest";
import crypto from "crypto";
import { buildMessagingPurchase } from "./messaging-purchase";

const base = { value: 2450, currency: "BDT", orderNumber: "AZ-1001", phone: "01812345678", confirmedAt: new Date("2026-12-17T10:00:00Z"), pageId: "PAGE1", wabaId: "WABA1" };

describe("buildMessagingPurchase", () => {
  it("Messenger: page id + the customer's page-scoped id", () => {
    const e = buildMessagingPurchase({ ...base, chat: { channel: "MESSENGER", externalThreadId: "7001002003004005", adId: "1", ctwaClid: null } });
    expect(e).toEqual({
      event_name: "Purchase",
      event_time: 1_797_501_600,
      action_source: "business_messaging",
      messaging_channel: "messenger",
      user_data: { page_id: "PAGE1", page_scoped_user_id: "7001002003004005" },
      custom_data: { currency: "BDT", value: 2450, order_id: "AZ-1001" },
    });
  });

  it("WhatsApp with an ad click id sends it unhashed with the WABA", () => {
    const e = buildMessagingPurchase({ ...base, chat: { channel: "WHATSAPP", externalThreadId: "8801812345678", adId: "1", ctwaClid: "ARAk" } });
    expect(e).toMatchObject({ messaging_channel: "whatsapp", user_data: { whatsapp_business_account_id: "WABA1", ctwa_clid: "ARAk" } });
  });

  it("WhatsApp without a click id falls back to the hashed phone", () => {
    const e = buildMessagingPurchase({ ...base, chat: { channel: "WHATSAPP", externalThreadId: "8801812345678", adId: null, ctwaClid: null } });
    const ph = crypto.createHash("sha256").update("8801812345678").digest("hex");
    expect(e).toMatchObject({ user_data: { whatsapp_business_account_id: "WABA1", page_id: "PAGE1", ph: [ph] } });
  });

  it("skips what Meta cannot take, with a reason", () => {
    expect(buildMessagingPurchase({ ...base, chat: { channel: "INSTAGRAM", externalThreadId: "1", adId: null, ctwaClid: null } })).toHaveProperty("skip");
    expect(buildMessagingPurchase({ ...base, pageId: "", chat: { channel: "MESSENGER", externalThreadId: "1", adId: null, ctwaClid: null } })).toEqual({ skip: "Facebook Page is not connected" });
    expect(buildMessagingPurchase({ ...base, wabaId: "", chat: { channel: "WHATSAPP", externalThreadId: "1", adId: null, ctwaClid: null } })).toEqual({ skip: "WhatsApp Business Account is not connected" });
  });
});
