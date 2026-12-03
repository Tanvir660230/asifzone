import crypto from "crypto";
import { describe, expect, it } from "vitest";
import { googleClickIds } from "../meta/capi";
import { attributionFromContext, consentFromContext } from "./attribution";
import { buildGoogleDelivered, buildMetaDelivered, buildTikTokDelivered, deliveredValue, googleEmail, isDeliveredTransition, type SignalOrder } from "./events";

const sha = (v: string) => crypto.createHash("sha256").update(v).digest("hex");
const DELIVERED_AT = new Date("2026-12-03T10:00:00Z");
const BROWSER = { clientIpAddress: "203.0.113.9", clientUserAgent: "Mozilla/5.0 (Linux; Android 14)", fbp: "fb.1.1733300000000.1", gclid: "Cj0KCQiA_test_gclid_1" };

function order(overrides: Partial<SignalOrder> = {}): SignalOrder {
  return {
    id: "o1",
    orderNumber: "ORD-1",
    status: "DELIVERED",
    total: "1360",
    courierCollectedAmount: null,
    customerName: "Rahim Uddin",
    customerEmail: "Rahim.Uddin+eid@Gmail.com",
    customerPhone: "01712345678",
    customerId: "c1",
    shippingDistrict: "Dhaka",
    shippingDivision: "Dhaka",
    items: [
      { variantId: "v1", quantity: 2, returnedQuantity: 1, priceSnapshot: "500" },
      { variantId: "v2", quantity: 1, returnedQuantity: 1, priceSnapshot: "300" },
    ],
    attribution: { orderId: "o1", consent: "GRANTED", ...attributionFromContext(BROWSER), identityScrubbedAt: null, createdAt: DELIVERED_AT },
    ...overrides,
  } as unknown as SignalOrder;
}

const input = (o: SignalOrder) => ({ order: o, currency: "BDT", deliveredAt: DELIVERED_AT, webOrigin: "https://shop.test" });

describe("isDeliveredTransition", () => {
  it("is the first move into a delivered state only", () => {
    expect(isDeliveredTransition("SHIPPED", "DELIVERED")).toBe(true);
    expect(isDeliveredTransition("PACKED", "PARTIALLY_DELIVERED")).toBe(true);
    expect(isDeliveredTransition("PARTIALLY_DELIVERED", "DELIVERED")).toBe(false);
    expect(isDeliveredTransition("DELIVERED", "RETURNED")).toBe(false);
    expect(isDeliveredTransition("SHIPPED", "CANCELLED")).toBe(false);
  });
});

describe("deliveredValue", () => {
  it("is the cash the courier reported collecting, whenever it reported one", () => {
    expect(deliveredValue(order({ courierCollectedAmount: "1300" } as never)).value).toBe(1300);
    expect(deliveredValue(order({ status: "PARTIALLY_DELIVERED", courierCollectedAmount: "560" } as never)).value).toBe(560);
  });

  it("falls back to the total for a full delivery and to the kept lines for a partial one", () => {
    expect(deliveredValue(order())).toMatchObject({ value: 1360, lines: [{ variantId: "v1", quantity: 2 }, { variantId: "v2", quantity: 1 }] });
    expect(deliveredValue(order({ status: "PARTIALLY_DELIVERED" } as never))).toEqual({ value: 500, lines: [{ variantId: "v1", quantity: 1, price: 500 }] });
  });
});

describe("buildMetaDelivered", () => {
  it("is a website DeliveredPurchase at the delivery moment, with the stored browser and the hashed contact", () => {
    expect(buildMetaDelivered(input(order()))).toMatchObject({
      event_name: "DeliveredPurchase",
      event_time: DELIVERED_AT.getTime() / 1000,
      event_id: "delivered_ORD-1",
      action_source: "website",
      event_source_url: "https://shop.test/order-confirmation/ORD-1",
      user_data: { fbp: BROWSER.fbp, client_ip_address: BROWSER.clientIpAddress, client_user_agent: BROWSER.clientUserAgent, ph: [sha("8801712345678")] },
      custom_data: { currency: "BDT", value: 1360, order_id: "ORD-1", content_ids: ["v1", "v2"], num_items: 3 },
    });
  });

  it("is null once the user agent is wiped (Meta requires it on a website event)", () => {
    const o = order();
    expect(buildMetaDelivered(input({ ...o, attribution: { ...o.attribution!, userAgent: null } }))).toBeNull();
  });
});

describe("buildTikTokDelivered", () => {
  it("uses the shared TikTok user block: E.164 phone, visitor-or-customer external id", () => {
    const event = buildTikTokDelivered(input(order()));
    expect(event).toMatchObject({ event: "DeliveredPurchase", event_time: DELIVERED_AT.getTime() / 1000, event_id: "delivered_ORD-1" });
    expect(event.user).toMatchObject({ phone: sha("+8801712345678"), external_id: sha("c1"), ip: BROWSER.clientIpAddress });
  });
});

describe("buildGoogleDelivered", () => {
  it("matches on the click id and Google-normalized hashes, states consent, and times it at delivery", () => {
    expect(buildGoogleDelivered(input(order()))).toEqual({
      transactionId: "ORD-1",
      eventTimestamp: DELIVERED_AT.toISOString(),
      eventSource: "WEB",
      conversionValue: 1360,
      currency: "BDT",
      adIdentifiers: { gclid: BROWSER.gclid, landingPageDeviceInfo: { userAgent: BROWSER.clientUserAgent, ipAddress: BROWSER.clientIpAddress } },
      userData: { userIdentifiers: [{ emailAddress: sha("rahimuddin@gmail.com") }, { phoneNumber: sha("+8801712345678") }] },
      consent: { adUserData: "CONSENT_GRANTED", adPersonalization: "CONSENT_GRANTED" },
    });
  });

  it("is null with nothing to match on", () => {
    const o = order({ customerEmail: null, customerPhone: "" } as never);
    expect(buildGoogleDelivered(input({ ...o, attribution: { ...o.attribution!, gclid: null } }))).toBeNull();
  });
});

describe("googleEmail", () => {
  it("drops dots and +tags for Gmail only", () => {
    expect(googleEmail(" Rahim.Uddin+eid@Gmail.com ")).toBe("rahimuddin@gmail.com");
    expect(googleEmail("a.b+c@googlemail.com")).toBe("ab@googlemail.com");
    expect(googleEmail("Rahim.Uddin+eid@yahoo.com")).toBe("rahim.uddin+eid@yahoo.com");
  });
});

describe("googleClickIds", () => {
  it("prefers the storefront's cookies, falls back to the Google tag's, and drops junk", () => {
    expect(googleClickIds({ az_gclid: "Cj0KCQiA_abc-123", _gcl_aw: "GCL.1733300000.OTHERclickid" })).toEqual({ gclid: "Cj0KCQiA_abc-123" });
    expect(googleClickIds({ _gcl_aw: "GCL.1733300000.Cj0KCQiA_fromtag", _gcl_gb: "GCL.1733300000.0AAAAAbraid12" })).toEqual({ gclid: "Cj0KCQiA_fromtag", gbraid: "0AAAAAbraid12" });
    expect(googleClickIds({ az_gclid: "<script>", _gcl_aw: "nonsense" })).toEqual({});
  });
});

describe("consent and attribution", () => {
  it("takes the storefront's cookie as the answer, else ad ids as evidence, else unknown", () => {
    expect(consentFromContext({ adConsent: "granted" })).toBe("GRANTED");
    expect(consentFromContext({ adConsent: "denied", gclid: "Cj0KCQiA_abc-123" })).toBe("DENIED");
    expect(consentFromContext({ fbp: "fb.1.1.1" })).toBe("GRANTED");
    expect(consentFromContext({ clientIpAddress: "203.0.113.9" })).toBe("UNKNOWN");
  });

  it("keeps only the decision and the store's visitor id without consent — no ad ids, IP or user agent", () => {
    expect(attributionFromContext({ adConsent: "denied", ...BROWSER, visitorId: "visitor-1" })).toEqual({ consent: "DENIED", visitorId: "visitor-1" });
    expect(attributionFromContext({ clientIpAddress: "203.0.113.9" })).toEqual({ consent: "UNKNOWN", visitorId: null });
    expect(attributionFromContext({ adConsent: "granted", ...BROWSER })).toMatchObject({ consent: "GRANTED", clientIp: BROWSER.clientIpAddress, gclid: BROWSER.gclid });
  });
});
